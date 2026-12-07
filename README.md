# Weldon

Weldon is an agent harness for developing software products with a clear method, traceability, and evidence of quality.

It guides the human owner from an initial need to a verified change. The methodology is configurable; the system maintains work state and checks the conditions required to move forward.

## Project status

The first-release design is agreed in [docs/design](docs/design) (TypeScript, `pi-ai`, Ink). Implemented: task registry, transition engine, and an agent that defines tasks through conversation and implements them (sandboxed on macOS), with a temporary line interface (`npm start`). Verification runs the checks declared in the methodology, shows the diff and records the human's acceptance. Run `npm test`. Weldon will be an independent product built from scratch. Pi has been studied as a reference, without a decision to reuse its libraries.

The working name is **Weldon**, with `weldon` as the proposed command. The directory remains `Weldone Agent`, as requested. The initial search did not identify a coding agent with the same name, but does not establish trademark, domain, or package availability.

## Reading order

1. [Product and scope](docs/product.md): purpose, principles, agreements, and proposed first release.
2. [Methodology and workflow](docs/workflow.md): board, definition, verification, and examples.
3. [Traceability and quality](docs/traceability.md): concepts, relationships, and history.
4. [Architecture](docs/architecture.md): technical responsibilities.

## Documentation conventions

- **Agreed** identifies decisions accepted during product definition.
- **Proposed** identifies specific recommendations awaiting approval.
- **Open** identifies decisions needed before implementing the relevant area.

This documentation describes product intent, not implemented capabilities. It is not yet an executable methodology file.
