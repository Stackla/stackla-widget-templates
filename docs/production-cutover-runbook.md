# Cutover runbook: new CDK stack

Ticket: [UGCPH-563](https://nostosolutions.atlassian.net/browse/UGCPH-563)

The Lambda is internal preview/authoring tooling behind an IAM Function URL. The new stack
uses different names than the old one, so both can run side by side until the old one is
removed. Do the steps per stage (staging first, then production).

| | Old | New |
|---|---|---|
| Stack | `widget-templates-<stage>` | `widget-templates-<stage>-service` |
| Function | `widget-templates-<stage>-main` | `widget-templates-<stage>-serve` |
| Role | `widget-templates-<stage>-<region>-lambdaRole` | `widget-templates-<stage>-lambda-role` |

## 1. Deploy the CDK stack

Run the `release.yml` workflow for the stage. It deploys `widget-templates-<stage>-service`;
the old stack is untouched. Note the new Function URL from the stack's Lambda console page
or `aws lambda get-function-url-config --function-name widget-templates-<stage>-serve --qualifier live`.

## 2. Test and switch

1. `npm run build:lambda && npm run smoke-test:lambda`
2. Call the new Function URL with a SigV4-signed request, for example
   `awscurl --service lambda --region <region> https://<new-url>/preview` and check for 200.
3. Give the template-authoring/QA audience the new Function URL.

Rollback: keep using the old URL; nothing has been removed yet.

## 3. Remove the old Serverless stack

Once nobody uses the old URL:

```sh
aws cloudformation delete-stack --stack-name widget-templates-<stage> --region <region>
aws cloudformation wait stack-delete-complete --stack-name widget-templates-<stage> --region <region>
```
