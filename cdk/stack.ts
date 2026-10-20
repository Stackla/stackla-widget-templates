import * as cdk from "aws-cdk-lib"
import * as iam from "aws-cdk-lib/aws-iam"
import * as lambda from "aws-cdk-lib/aws-lambda"
import * as logs from "aws-cdk-lib/aws-logs"
import { Construct } from "constructs"
import * as path from "path"

interface StageConfig {
  iamStatements: iam.PolicyStatementProps[]
}

const MODULE_NAME = "widget-templates"
const ACTION = "serve"

export const stackId = (stage: string) => `${MODULE_NAME}-${stage}-service`

const STAGE_CONFIGS: Record<"development" | "staging" | "production", StageConfig> = {
  development: {
    iamStatements: []
  },
  staging: {
    iamStatements: [
      {
        effect: iam.Effect.ALLOW,
        actions: ["s3:PutBucketTagging"],
        resources: ["*"]
      }
    ]
  },
  production: {
    iamStatements: []
  }
}

// Provisioned concurrency can't target $LATEST, so it is carried by a published alias.
const PROVISIONED_CONCURRENT_EXECUTIONS = 10

export interface WidgetTemplatesStackProps extends cdk.StackProps {
  stage: string
}

export class WidgetTemplatesStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: WidgetTemplatesStackProps) {
    super(scope, id, props)

    const { stage } = props
    if (!(stage in STAGE_CONFIGS)) {
      throw new Error(`Unknown stage "${stage}" — expected one of: ${Object.keys(STAGE_CONFIGS).join(", ")}`)
    }
    const config = STAGE_CONFIGS[stage as keyof typeof STAGE_CONFIGS]

    const functionName = `${MODULE_NAME}-${stage}-${ACTION}`
    const logGroup = new logs.LogGroup(this, "HandlerLogGroup", {
      logGroupName: `/aws/lambda/${functionName}`,
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    })

    const role = new iam.Role(this, "HandlerServiceRole", {
      roleName: `${MODULE_NAME}-${stage}-lambda-role`,
      assumedBy: new iam.ServicePrincipal("lambda.amazonaws.com"),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName("service-role/AWSLambdaBasicExecutionRole")]
    })
    for (const statement of config.iamStatements) {
      role.addToPolicy(new iam.PolicyStatement(statement))
    }

    const fn = new lambda.Function(this, "Handler", {
      functionName,
      role,
      code: lambda.Code.fromAsset(path.join(__dirname, "../dist-lambda")),
      handler: "src/functions/main/handler.main",
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      timeout: cdk.Duration.seconds(30),
      memorySize: 1024,
      logGroup,
      environment: {
        APP_ENV: stage
      }
    })

    const alias = new lambda.Alias(this, "LiveAlias", {
      aliasName: "live",
      version: fn.currentVersion,
      provisionedConcurrentExecutions: PROVISIONED_CONCURRENT_EXECUTIONS
    })

    // Provisioned concurrency only applies to the alias, so the URL must target it.
    alias.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.AWS_IAM })
  }
}
