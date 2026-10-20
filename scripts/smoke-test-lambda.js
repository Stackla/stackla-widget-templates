#!/usr/bin/env node
// Invokes the esbuild-bundled Lambda handler in-process with a Function-URL-shaped event.
// Loading the module exercises everything eagerly initialized in src/libs/express.ts (view
// engine registration, middleware, mock routes), which a CloudFormation-template assertion
// can't catch.
//
// Uses a route with no on-disk template dependency (a static JSON mock), because
// getContent() resolves `dist/<widgetType>` via 5 literal `../` segments from the
// handler's __dirname, which does not resolve inside the deployment package layout.
const path = require("path")

const handlerPath = path.resolve(__dirname, "../dist-lambda/src/functions/main/handler.js")

const event = {
  version: "2.0",
  routeKey: "$default",
  rawPath: "/development/stackla/cs/image/disable",
  rawQueryString: "",
  headers: { "content-type": "text/plain" },
  requestContext: {
    http: {
      method: "GET",
      path: "/development/stackla/cs/image/disable",
      sourceIp: "127.0.0.1"
    }
  },
  isBase64Encoded: false
}

async function main() {
  const { main: handler } = require(handlerPath)
  const response = await handler(event, {})

  if (response.statusCode !== 200) {
    throw new Error(
      `Expected statusCode 200 from GET /development/stackla/cs/image/disable, got ${response.statusCode}: ${response.body}`
    )
  }

  const body = response.isBase64Encoded ? Buffer.from(response.body, "base64").toString("utf8") : response.body

  if (!JSON.parse(body).success) {
    throw new Error(`Expected {"success":true}, got: ${body.slice(0, 200)}`)
  }

  console.info("Smoke test passed: bundled handler booted and served a request end-to-end")
  // apicache schedules an interval that keeps the event loop alive; exit explicitly.
  process.exit(0)
}

main().catch(error => {
  console.error("Lambda smoke test failed:", error)
  process.exit(1)
})
