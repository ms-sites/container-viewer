// Turn a cooking video (its frames, what is said, its caption) or page text into a structured recipe with Claude.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod/v4';

export const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';

export const RecipeSchema = z.object({
  isRecipe: z.boolean().describe('false if the content contains no recipe at all'),
  title: z.string(),
  description: z.string().describe('One or two sentences about the dish'),
  servings: z.string().describe('e.g. "4 servings"; empty string if unknown'),
  totalTime: z.string().describe('e.g. "35 min"; empty string if unknown'),
  ingredients: z.array(z.object({
    name: z.string().describe('Ingredient name only, e.g. "unsalted butter"'),
    quantity: z.string().describe('e.g. "2", "1/2"; empty string if none'),
    unit: z.string().describe('e.g. "cups", "tbsp", "g"; empty string if none'),
    notes: z.string().describe('e.g. "softened", "finely chopped"; empty string if none'),
    estimated: z.boolean().describe('true if the amount was not stated and you estimated it'),
  })),
  steps: z.array(z.string()).describe('Clear, numbered-order cooking steps, one action group per step'),
  tips: z.array(z.string()).describe('Useful tips mentioned by the creator; may be empty'),
});

const SYSTEM = `You turn social media cooking videos into clean, cookable recipes.

You receive whatever was available for a video or page: its title, caption or description, a transcript of what was said, frames taken from the video in order, and sometimes structured recipe data. Use all of it together. The frames often show what the transcript never says: ingredients going into the pan, packages and labels, amounts and recipe cards written on screen as text overlays. Read on-screen text carefully. A speech transcript was made automatically and can mishear words; correct obvious mistakes from context and the frames.

Videos often show ingredients without saying amounts; when an amount is missing, give a sensible estimate for the dish and mark it estimated. Do not invent ingredients that nothing in the video or text gives a sign of, except obvious basics the steps require (salt, oil, water). Write steps a home cook can follow without the video.

Keep the original ingredients exactly as the creator used them, even if they are not kosher. A separate step adapts the recipe for kashrut, so do not substitute anything yourself.

If the content contains no recipe at all, set isRecipe to false and leave the lists empty.`;

function sourceToPrompt(src) {
  const parts = [];
  if (src.title) parts.push(`<title>${src.title}</title>`);
  if (src.author) parts.push(`<creator>${src.author}</creator>`);
  if (src.description) parts.push(`<caption>\n${src.description}\n</caption>`);
  if (src.structured) {
    parts.push(`<structured_recipe>\nIngredients:\n${src.structured.ingredientLines.join('\n')}\n\nInstructions:\n${src.structured.instructionLines.join('\n')}\nServings: ${src.structured.servings}\n</structured_recipe>`);
  }
  if (src.transcript) {
    const how = src.transcriptSource === 'speech' ? 'transcribed automatically from the audio' : 'from the video captions';
    parts.push(`<transcript source="${how}">\n${src.transcript}\n</transcript>`);
  }
  if (src.frames?.length) parts.push(`The ${src.frames.length} images above are frames from the video, in order.`);
  if (src.pastedText) parts.push(`<pasted_by_user>\n${src.pastedText}\n</pasted_by_user>`);
  return `Here is the content shared from ${src.platform || 'the web'} (${src.url || 'no link'}):\n\n${parts.join('\n\n')}\n\nExtract the recipe.`;
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Frames first (each labelled with its time), then the text. */
function buildContent(src) {
  const frames = (src.frames || []).flatMap((f) => [
    { type: 'text', text: `Frame at ${clock(f.at)}` },
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.data } },
  ]);
  return frames.length ? [...frames, { type: 'text', text: sourceToPrompt(src) }] : sourceToPrompt(src);
}

let defaultClient;
function client() {
  defaultClient ??= new Anthropic();
  return defaultClient;
}

/**
 * @param {object} src  output of fetchSource (plus optional pastedText)
 * @param {{client?: Anthropic}} [opts]
 */
export async function extractRecipe(src, opts = {}) {
  const c = opts.client || client();
  const response = await c.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    // On a safety-classifier decline the API retries on a fallback model in the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: betaZodOutputFormat(RecipeSchema) },
    system: SYSTEM,
    messages: [{ role: 'user', content: buildContent(src) }],
  });

  if (response.stop_reason === 'refusal') {
    const err = new Error('The recipe could not be processed.');
    err.status = 422;
    throw err;
  }
  if (response.stop_reason === 'max_tokens' || !response.parsed_output) {
    throw new Error(`Recipe extraction failed (stop_reason=${response.stop_reason})`);
  }
  return response.parsed_output;
}

export const _internal = { sourceToPrompt, buildContent, SYSTEM };
