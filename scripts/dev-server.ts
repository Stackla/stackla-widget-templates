// Local dev/E2E server. expressApp (src/libs/express.ts) is framework-agnostic; the Lambda
// handler wraps it for event translation, which also does two things this server must
// replicate:
//
// 1. The wrapper sets `req.body` to the raw request body string. express.ts routes call
//    `JSON.parse(req.body)` themselves (no body-parser is registered), so a bare
//    `expressApp.listen()` would get `req.body === undefined` and throw.
// 2. That throw is an unhandled rejection in an async handler, which kills the process
//    by default. Lambda isolates invocations; a long-running server does not.
import * as http from "http"
import expressApp from "../src/libs/express"

process.on("unhandledRejection", reason => {
  console.error("Unhandled rejection in dev server (request-level, continuing):", reason)
})

function getPort(): number {
  const env = process.env.APP_ENV || "development"
  switch (env) {
    case "development":
    case "pipeline":
    case "testing":
      return 4003
    default:
      return 80
  }
}

const port = getPort()

const server = http.createServer((req, res) => {
  const withBody = req as http.IncomingMessage & { body?: string }
  const chunks: Buffer[] = []
  req.on("data", (chunk: Buffer) => chunks.push(chunk))
  req.on("end", () => {
    if (chunks.length > 0) {
      withBody.body = Buffer.concat(chunks).toString("utf8")
    }
    expressApp(req, res)
  })
})

server.listen(port, () => {
  console.info(`widget-templates dev server listening on http://127.0.0.1:${port}`)
})
