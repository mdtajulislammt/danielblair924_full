/**
 * Manage the Strava webhook push subscription (one per Strava app).
 *
 *   npm run strava:sub:list
 *   npm run strava:sub:create
 *   npm run strava:sub:delete -- <subscriptionId>
 *
 * Reads STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_WEBHOOK_CALLBACK_URL and
 * STRAVA_WEBHOOK_VERIFY_TOKEN from the environment / .env. Secrets are never printed.
 *
 * `create` makes Strava call GET <callback_url> immediately to verify the token,
 * so the backend must already be deployed and reachable at that URL.
 */
import 'dotenv/config';

const ENDPOINT = 'https://www.strava.com/api/v3/push_subscriptions';

function requireEnv(...keys: string[]): Record<string, string> {
  const missing = keys.filter((k) => !process.env[k]?.trim());
  if (missing.length > 0) {
    console.error(`Missing required env: ${missing.join(', ')}`);
    process.exit(1);
  }
  return Object.fromEntries(keys.map((k) => [k, process.env[k]!.trim()]));
}

async function printResponse(response: Response): Promise<void> {
  const text = await response.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // keep raw text
  }
  if (!response.ok) {
    console.error(`Strava responded HTTP ${response.status}:`, body);
    process.exit(1);
  }
  console.log(JSON.stringify(body, null, 2));
}

async function list(): Promise<void> {
  const env = requireEnv('STRAVA_CLIENT_ID', 'STRAVA_CLIENT_SECRET');
  const params = new URLSearchParams({
    client_id: env.STRAVA_CLIENT_ID,
    client_secret: env.STRAVA_CLIENT_SECRET,
  });
  await printResponse(await fetch(`${ENDPOINT}?${params.toString()}`));
}

async function create(): Promise<void> {
  const env = requireEnv(
    'STRAVA_CLIENT_ID',
    'STRAVA_CLIENT_SECRET',
    'STRAVA_WEBHOOK_CALLBACK_URL',
    'STRAVA_WEBHOOK_VERIFY_TOKEN',
  );
  console.log(
    `Creating subscription for callback ${env.STRAVA_WEBHOOK_CALLBACK_URL} ...`,
  );
  const body = new URLSearchParams({
    client_id: env.STRAVA_CLIENT_ID,
    client_secret: env.STRAVA_CLIENT_SECRET,
    callback_url: env.STRAVA_WEBHOOK_CALLBACK_URL,
    verify_token: env.STRAVA_WEBHOOK_VERIFY_TOKEN,
  });
  await printResponse(await fetch(ENDPOINT, { method: 'POST', body }));
}

async function remove(id: string | undefined): Promise<void> {
  if (!id || !/^\d+$/.test(id)) {
    console.error('Usage: npm run strava:sub:delete -- <subscriptionId>');
    process.exit(1);
  }
  const env = requireEnv('STRAVA_CLIENT_ID', 'STRAVA_CLIENT_SECRET');
  const params = new URLSearchParams({
    client_id: env.STRAVA_CLIENT_ID,
    client_secret: env.STRAVA_CLIENT_SECRET,
  });
  const response = await fetch(`${ENDPOINT}/${id}?${params.toString()}`, {
    method: 'DELETE',
  });
  if (response.status === 204) {
    console.log(`Deleted subscription ${id}`);
    return;
  }
  await printResponse(response);
}

const [command, arg] = process.argv.slice(2);

const commands: Record<string, () => Promise<void>> = {
  list,
  create,
  delete: () => remove(arg),
};

const run = commands[command];
if (!run) {
  console.error(
    'Usage: strava-subscription <list|create|delete> [subscriptionId]',
  );
  process.exit(1);
}

run().catch((err: unknown) => {
  console.error(
    `Request failed: ${err instanceof Error ? err.message : String(err)}`,
  );
  process.exit(1);
});
