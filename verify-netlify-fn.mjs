/* Netlify Function 本地冒烟：不装 netlify CLI，直接把 Request 丢给 handler。
 * 用法：node verify-netlify-fn.mjs
 * 覆盖三种路径写法（线上地址 / CLI 模拟头 / 直连函数路径）、404、405、访问计数。 */
import handler from './netlify/functions/api.mjs';

const SITE = 'https://example.netlify.app';
const results = [];
let failed = 0;

async function call(path, init = {}, headers = {}) {
  const res = await handler(new Request(SITE + path, { ...init, headers: { ...(init.headers || {}), ...headers } }));
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text.slice(0, 200);
  }
  return { status: res.status, body };
}

function check(name, ok, detail) {
  results.push({ name, ok, detail });
  if (!ok) failed += 1;
}

const health = await call('/api/health');
check(
  'health 200 + netlify 引擎',
  health.status === 200 && health.body.ok === true && health.body.engine === 'netlify',
  health
);
const sources = (health.body.sources || []).map((s) => s.key || s.id || s);
check('health 带 4 个音源且酷我置首', sources.length === 4 && sources[0] === 'kuwo', sources);

const slash = await call('/api/health/');
check('尾斜杠 /api/health/ 也认', slash.status === 200 && slash.body.ok === true, slash.status);

/* redirect 转发后的两种真实形态：to = /.netlify/functions/api/:splat */
const fnHealth = await call('/.netlify/functions/api/health');
check('redirect 目标形态 /.netlify/functions/api/health', fnHealth.status === 200 && fnHealth.body.engine === 'netlify', fnHealth.status);

const bare = await call('/api');
check('裸 /api 当作 health 返回', bare.status === 200 && bare.body.ok === true && bare.body.engine === 'netlify', bare.status);

const bareFn = await call('/.netlify/functions/api');
check('裸 /.netlify/functions/api 也当作 health', bareFn.status === 200 && bareFn.body.ok === true, bareFn.status);

const fnSearch = await call('/.netlify/functions/api/search?key=%E6%99%B4%E5%A4%A9&pn=1&source=kuwo');
const fnList = (fnSearch.body && (fnSearch.body.list || fnSearch.body.songs || fnSearch.body.data)) || [];
check('redirect 形态带 query 的搜索可用', fnSearch.status === 200 && fnList.length > 0, { status: fnSearch.status, count: fnList.length });

const viaHeader = await call('/.netlify/functions/api', {}, { 'x-nf-original-request-path': '/api/sources' });
check(
  'CLI 模拟头 x-nf-original-request-path 路由到 /api/sources',
  viaHeader.status === 200 && viaHeader.body.ok === true && Array.isArray(viaHeader.body.sources),
  viaHeader.status
);

const direct = await call('/.netlify/functions/api/sources');
check('直连函数路径 /.netlify/functions/api/sources 路由到 /api/sources', direct.status === 200 && direct.body.ok === true, direct.status);

const nothing = await call('/api/nope');
check('未知接口返回 404', nothing.status === 404, nothing);

const getVisits = await call('/api/visits');
check('GET /api/visits 返回 405', getVisits.status === 405, getVisits.status);

const postVisits = await call('/api/visits', { method: 'POST' });
check(
  'POST /api/visits 返回计数',
  postVisits.status === 200 && postVisits.body.ok === true && Number.isFinite(postVisits.body.total),
  postVisits.body
);

const search = await call('/api/search?key=%E6%99%B4%E5%A4%A9&pn=1&source=kuwo');
const list = (search.body && (search.body.list || search.body.songs || search.body.data)) || [];
check('搜索接口有结果', search.status === 200 && list.length > 0, {
  status: search.status,
  count: list.length,
  first: list[0] ? { name: list[0].name, id: list[0].id } : null,
});

for (const r of results) {
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : '  → ' + JSON.stringify(r.detail)}`);
}
console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
