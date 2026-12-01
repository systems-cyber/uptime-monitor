// What the dashboard shows. Public: anyone with the link can see it.
import { buildView } from '../lib/history.js';
import { load } from '../lib/store.js';
import { json } from '../lib/http.js';

export async function GET() {
  return json(buildView(await load()));
}
