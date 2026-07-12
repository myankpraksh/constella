/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as approvals from "../approvals.js";
import type * as assets from "../assets.js";
import type * as bridge from "../bridge.js";
import type * as constants from "../constants.js";
import type * as http from "../http.js";
import type * as journal from "../journal.js";
import type * as lib_bridgeAuth from "../lib/bridgeAuth.js";
import type * as lib_guards from "../lib/guards.js";
import type * as lib_workflow from "../lib/workflow.js";
import type * as publications from "../publications.js";
import type * as runs from "../runs.js";
import type * as tools from "../tools.js";
import type * as validators from "../validators.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  approvals: typeof approvals;
  assets: typeof assets;
  bridge: typeof bridge;
  constants: typeof constants;
  http: typeof http;
  journal: typeof journal;
  "lib/bridgeAuth": typeof lib_bridgeAuth;
  "lib/guards": typeof lib_guards;
  "lib/workflow": typeof lib_workflow;
  publications: typeof publications;
  runs: typeof runs;
  tools: typeof tools;
  validators: typeof validators;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
