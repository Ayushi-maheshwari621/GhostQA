# GhostQA design decisions

## What the model controls

GhostQA builds checks from observed pages, form attributes and explicit public text expectations. Local Qwen ranks up to 30 candidates by index. It receives predefined check descriptions and page numbers. Raw site text, locators and owner prose stay out of the prompt. Zod validates the ranking before the planner applies it.

## Where permissions are enforced

The API authenticates the account and checks project ownership. Socket.IO checks run ownership when a client joins a room. In production, the API and worker also require account-specific grants and DNS proof for every enabled origin.

The browser adapter binds the cancellation signal and origin policy before exploration. The GET transport checks destinations before connecting, pins approved addresses and repeats the check at each redirect. The Node-only origin helpers live outside the browser bundle.

## Why interactions need review

The owner selects skipped checks from a completed run. The API derives action hashes from stored scenarios. On the next run the worker checks the project scope and matches each selection to its original URL, locator, value and key. A changed action stays blocked.

The demo uses Tab to move focus away from a field. Pressing Enter can trigger a sandbox error because form submission is disabled. The field checks measure browser errors on blur and make no claim about server-side validation.

## How findings are confirmed

The worker repeats a failed scenario three times. The reporter compares the assertion and observed failure across attempts. Reports include the initial navigation. When multiple checks see the same failed request, the shortest reproduction sequence takes precedence. Sensitive findings omit replay files.

## What happens after a crash

BullMQ carries only a run ID. MongoDB stores the run state, approvals and event history. The worker can restore a missing queued job. Once execution has started, a lost worker causes the run to fail without repeating potentially sensitive actions. HTTP polling recovers persisted events when live delivery fails.

See [verification](VERIFICATION.md) for test coverage and [operations](DEPLOYMENT.md) for configuration.
