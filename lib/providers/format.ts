// Asking a model for JSON of a given shape. Every vendor has its own field for
// it, and plenty of models can't do it, so each request can step down: to any
// JSON at all, and then to nothing. The prompt always asks for the shape too.
import type { Fallback } from "./http";
import type { ChatConfig } from "./types";

type Body = Record<string, any>;

export const ABOUT_FORMAT = /response_format|json_schema|json_object|text\.format|output_config\.format|structured.?output|schema|grammar/i;

// These go first in a request's fallbacks: the later ones would mistake a
// complaint about the format for one about something else
export const steppingDown = (...steps: Array<(body: Body) => void>): Fallback[] =>
  steps.map((apply) => ({ match: ABOUT_FORMAT, apply }));

type Format = ChatConfig["format"];

export const completionsFormat = (format: Format, structured?: boolean): Body =>
  !format ? {}
  : structured === false ? { response_format: { type: "json_object" } }
  : { response_format: { type: "json_schema", json_schema: { ...format, strict: true } } };

export const responsesFormat = (format: Format): Body =>
  format ? { text: { format: { type: "json_schema", ...format, strict: true } } } : {};
