import { App } from "aws-cdk-lib"
import { Match, Template } from "aws-cdk-lib/assertions"
import * as fs from "fs"
import * as path from "path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { WidgetTemplatesStack, stackId } from "./stack"

const distLambdaDir = path.resolve(__dirname, "../dist-lambda")
const handlerDir = path.join(distLambdaDir, "src/functions/main")

beforeAll(() => {
  fs.mkdirSync(handlerDir, { recursive: true })
  fs.writeFileSync(path.join(handlerDir, "handler.js"), "exports.main = async () => {};")
})

afterAll(() => {
  fs.rmSync(distLambdaDir, { recursive: true, force: true })
})

const STAGES = ["development", "staging", "production"]
const OLD_NAMES = (stage: string) => ({
  stack: `widget-templates-${stage}`,
  fn: `widget-templates-${stage}-main`,
  role: `widget-templates-${stage}-us-west-1-lambdaRole`
})

function synthStack(stage: string, region = "us-west-1") {
  const app = new App()
  const stack = new WidgetTemplatesStack(app, stackId(stage), {
    env: { account: "123456789012", region },
    stage
  })
  return Template.fromStack(stack)
}

function getFunctionProperties(template: Template) {
  template.resourceCountIs("AWS::Lambda::Function", 1)
  const [, fn] = Object.entries(template.findResources("AWS::Lambda::Function"))[0]
  return fn.Properties
}

describe("WidgetTemplatesStack", () => {
  it("throws for an unrecognized stage", () => {
    expect(() => synthStack("typo-stage")).toThrow(/Unknown stage/)
  })

  it("configures the Lambda function runtime, architecture, handler, timeout, and memory", () => {
    const template = synthStack("staging")

    template.hasResourceProperties("AWS::Lambda::Function", {
      Runtime: "nodejs20.x",
      Architectures: ["arm64"],
      Handler: "src/functions/main/handler.main",
      Timeout: 30,
      MemorySize: 1024
    })
  })

  it.each(STAGES)("names the stack, function, log group, and role deterministically in %s", stage => {
    const template = synthStack(stage)

    expect(stackId(stage)).toBe(`widget-templates-${stage}-service`)

    const props = getFunctionProperties(template)
    expect(props.FunctionName).toBe(`widget-templates-${stage}-serve`)

    template.hasResourceProperties("AWS::Logs::LogGroup", {
      LogGroupName: `/aws/lambda/widget-templates-${stage}-serve`,
      RetentionInDays: 14
    })

    const [, role] = Object.entries(template.findResources("AWS::IAM::Role"))[0]
    expect(role.Properties.RoleName).toBe(`widget-templates-${stage}-lambda-role`)
    expect(role.Properties.RoleName).toMatch(/-lambda-role$/)
  })

  it.each(STAGES)("uses names that differ from the previous deployment in %s", stage => {
    const template = synthStack(stage)
    const old = OLD_NAMES(stage)

    expect(stackId(stage)).not.toBe(old.stack)
    expect(getFunctionProperties(template).FunctionName).not.toBe(old.fn)
    template.resourcePropertiesCountIs("AWS::IAM::Role", { RoleName: old.role }, 0)
    template.resourcePropertiesCountIs("AWS::Logs::LogGroup", { LogGroupName: `/aws/lambda/${old.fn}` }, 0)
  })

  it.each(STAGES)("keeps every physical name within 64 characters in %s", stage => {
    const template = synthStack(stage)

    const names = [
      stackId(stage),
      getFunctionProperties(template).FunctionName,
      Object.values(template.findResources("AWS::IAM::Role"))[0].Properties.RoleName
    ]
    for (const name of names) {
      expect(name.length).toBeLessThanOrEqual(64)
    }
  })

  it("sets APP_ENV to the stage and does not attach a VPC", () => {
    for (const stage of ["development", "staging", "production"]) {
      const template = synthStack(stage)
      const props = getFunctionProperties(template)

      expect(props.Environment.Variables.APP_ENV).toBe(stage)
      expect(props.VpcConfig).toBeUndefined()
    }
  })

  it("does not grant extra IAM statements in development", () => {
    const template = synthStack("development")

    template.resourcePropertiesCountIs(
      "AWS::IAM::Policy",
      Match.objectLike({
        PolicyDocument: Match.objectLike({
          Statement: Match.arrayWith([Match.objectLike({ Action: Match.stringLikeRegexp("^s3:|^lambda:") })])
        })
      }),
      0
    )
  })

  it("grants s3:PutBucketTagging on all resources in staging", () => {
    const template = synthStack("staging")

    template.hasResourceProperties("AWS::IAM::Policy", {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: "Allow",
            Action: "s3:PutBucketTagging",
            Resource: "*"
          })
        ])
      })
    })
  })

  it("grants no extra IAM statements in production", () => {
    const template = synthStack("production")

    template.resourcePropertiesCountIs(
      "AWS::IAM::Policy",
      Match.objectLike({
        PolicyDocument: Match.objectLike({
          Statement: Match.arrayWith([Match.objectLike({ Action: Match.stringLikeRegexp("^s3:|^lambda:") })])
        })
      }),
      0
    )
  })

  // Provisioned concurrency can't apply to $LATEST, so it must be carried by an alias.
  it.each(["development", "staging", "production"])(
    "publishes a 'live' alias with provisioned concurrency 10 in %s",
    stage => {
      const template = synthStack(stage)

      template.hasResourceProperties("AWS::Lambda::Alias", {
        Name: "live",
        ProvisionedConcurrencyConfig: {
          ProvisionedConcurrentExecutions: 10
        }
      })
    }
  )

  // AWS::Lambda::Url binds to an alias via TargetFunctionArn (the underlying function)
  // plus a separate Qualifier naming the alias — not a Ref to the alias resource itself.
  // Qualifier: "live" is what actually routes traffic through the provisioned-concurrency
  // alias instead of $LATEST; asserting it directly is the load-bearing check here.
  it.each(["development", "staging", "production"])(
    "binds the IAM-authorized function URL to the 'live' alias (not $LATEST) in %s",
    stage => {
      const template = synthStack(stage)

      template.hasResourceProperties("AWS::Lambda::Url", {
        AuthType: "AWS_IAM",
        Qualifier: "live"
      })
    }
  )
})
