import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const DEFAULT_BASE_URL = 'https://app.ansvisor.com';

/**
 * The folder the CLI keeps its config in:
 * `ANSVISOR_CONFIG_DIR`, else `%APPDATA%\ansvisor` on Windows,
 * else `$XDG_CONFIG_HOME/ansvisor`, else `~/.config/ansvisor`.
 */
export function configDir(env = process.env, platform = process.platform) {
  if (env.ANSVISOR_CONFIG_DIR) return env.ANSVISOR_CONFIG_DIR;
  if (platform === 'win32' && env.APPDATA) return join(env.APPDATA, 'ansvisor');
  const base = env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(base, 'ansvisor');
}

export function configPath(env = process.env, platform = process.platform) {
  return join(configDir(env, platform), 'config.json');
}

/** The stored config, or an empty object when there is none. */
export async function readConfig(env = process.env) {
  let text;
  try {
    text = await readFile(configPath(env), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    throw new Error(
      `The config file ${configPath(env)} is not valid JSON. Run "ansvisor login" again.`,
    );
  }
}

/**
 * Writes the config readable by its owner only: the folder 0700 and the file
 * 0600. `chmod` runs after the write too, so a file that already existed with
 * wider permissions is narrowed.
 */
export async function writeConfig(config, env = process.env) {
  const dir = configDir(env);
  const file = configPath(env);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(file, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  await chmod(file, 0o600);
  return file;
}

/** Deletes the config file. Returns whether there was one. */
export async function deleteConfig(env = process.env) {
  const file = configPath(env);
  try {
    await rm(file);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

export function normalizeBaseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

/** Whether the base URL would send the key unencrypted over a network. */
export function isInsecureRemote(baseUrl) {
  const url = new URL(baseUrl);
  if (url.protocol !== 'http:') return false;
  const host = url.hostname;
  return !(
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '127.0.0.1' ||
    host === '[::1]'
  );
}
