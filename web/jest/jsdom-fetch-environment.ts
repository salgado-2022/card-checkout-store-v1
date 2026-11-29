import { TestEnvironment as JsdomEnvironment } from 'jest-environment-jsdom';

// jsdom has no Fetch API, so msw cannot intercept `fetch` there. This environment copies the Fetch
// API globals of the Node.js runtime into the jsdom global. Only component tests that call the API
// opt in, with the docblock `@jest-environment ./jest/jsdom-fetch-environment.ts`. Every other test
// keeps the plain jsdom environment from jest.config.ts.
const FETCH_GLOBALS: Record<string, unknown> = {
  fetch,
  Request,
  Response,
  Headers,
  TextEncoder,
  TextDecoder,
  AbortController,
  AbortSignal,
  BroadcastChannel,
  ReadableStream,
  TransformStream,
  WritableStream,
  MessageEvent,
  structuredClone,
};

type EnvironmentArgs = ConstructorParameters<typeof JsdomEnvironment>;

export default class JsdomWithFetchEnvironment extends JsdomEnvironment {
  constructor(...args: EnvironmentArgs) {
    super(...args);
    Object.assign(this.global as unknown as Record<string, unknown>, FETCH_GLOBALS);
  }
}
