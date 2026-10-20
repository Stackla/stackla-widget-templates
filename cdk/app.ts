import * as cdk from "aws-cdk-lib"
import { WidgetTemplatesStack, stackId } from "./stack"

const app = new cdk.App()
const stage: string = app.node.tryGetContext("stage") ?? "development"

const region: string =
  app.node.tryGetContext("region") ?? process.env.AWS_REGION ?? process.env.CDK_DEFAULT_REGION ?? "us-east-1"

// Reuses the existing deploy bucket with the deployer's own credentials, so no separate bootstrap is needed.
const synthesizer = new cdk.CliCredentialsStackSynthesizer({
  fileAssetsBucketName: `stackla-serverless-${stage}-deploys`,
  bucketPrefix: "cdk-assets/"
})

const stack = new WidgetTemplatesStack(app, stackId(stage), {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region },
  stage,
  synthesizer
})

cdk.Tags.of(stack).add("cdk", "true")
app.synth()
