/**
 * The Gemini app names the model that answered without "Gemini": its answers
 * come with "3.1 Flash-Lite", "3.5 Flash-Lite" or "4 Hydrogen" (Anakin, Dec
 * 2026), stored as they are in prompt_results.model_used. No other engine
 * reports a bare version number and a name.
 */
export function isGeminiAppModel(name: string): boolean {
  return /^\d+(\.\d+)* [a-z]/i.test(name);
}
