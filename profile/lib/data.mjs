import { rng } from './util.mjs';

const API = 'https://api.github.com/graphql';
const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const SAFE = /^[A-Za-z0-9._-]+$/;

export const isPlaceholder = (login) => !login || /^your-username$/i.test(login);

export function projectList(cfg, login) {
  return (cfg.projects ?? []).slice(0, 4).map((p) => {
    const [owner, name] = String(p.repo ?? '').includes('/') ? p.repo.split('/') : [login, p.repo ?? ''];
    return { ...p, owner, name };
  });
}

// Real numbers when a token is available (always, inside GitHub Actions); sample numbers otherwise.
export async function loadData(cfg, today) {
  const login = process.env.PROFILE_USER || cfg.username;
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (!token || isPlaceholder(login)) return sampleData(cfg, login, today);
  return liveData(cfg, login, token);
}

async function gql(token, query, variables) {
  const res = await fetch(API, {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`GitHub API answered ${res.status}: ${json.message ?? ''}`);
  return json;
}

async function liveData(cfg, login, token) {
  const main = await gql(
    token,
    `query($login: String!) {
      user(login: $login) {
        login name
        pullRequests { totalCount }
        issues { totalCount }
        contributionsCollection {
          totalCommitContributions
          contributionCalendar { totalContributions weeks { contributionDays { date contributionCount contributionLevel } } }
        }
      }
    }`,
    { login },
  );
  if (main.errors || !main.data?.user) throw new Error(`Could not read GitHub user "${login}": ${JSON.stringify(main.errors)}`);
  const u = main.data.user;

  const repos = [];
  let after = null;
  let repoCount = 0;
  for (let page = 0; page < 10; page++) {
    const r = await gql(
      token,
      `query($login: String!, $after: String) {
        user(login: $login) {
          repositories(ownerAffiliations: OWNER, isFork: false, first: 100, after: $after, privacy: PUBLIC) {
            totalCount
            pageInfo { hasNextPage endCursor }
            nodes { name stargazerCount languages(first: 12, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name color } } } }
          }
        }
      }`,
      { login, after },
    );
    if (r.errors) throw new Error(`Could not read repositories: ${JSON.stringify(r.errors)}`);
    const conn = r.data.user.repositories;
    repoCount = conn.totalCount;
    repos.push(...conn.nodes);
    if (!conn.pageInfo.hasNextPage) break;
    after = conn.pageInfo.endCursor;
  }

  // The profile repo itself holds this script; it is not part of anyone's language mix.
  const exclude = new Set((cfg.languages?.exclude ?? []).map((s) => s.toLowerCase()));
  const sizes = new Map();
  for (const repo of repos) {
    if (repo.name.toLowerCase() === login.toLowerCase()) continue;
    for (const e of repo.languages.edges) {
      if (exclude.has(e.node.name.toLowerCase())) continue;
      const cur = sizes.get(e.node.name) ?? { name: e.node.name, color: e.node.color ?? '#8b949e', size: 0 };
      cur.size += e.size;
      sizes.set(e.node.name, cur);
    }
  }

  const projects = projectList(cfg, login);
  const found = {};
  const valid = projects.filter((p) => SAFE.test(p.owner) && SAFE.test(p.name));
  if (valid.length) {
    const q = valid
      .map((p, i) => `p${i}: repository(owner: "${p.owner}", name: "${p.name}") { description stargazerCount forkCount primaryLanguage { name color } }`)
      .join('\n');
    const r = await gql(token, `query { ${q} }`, {});
    valid.forEach((p, i) => {
      const repo = r.data?.[`p${i}`];
      if (repo) found[`${p.owner}/${p.name}`] = repo;
      else console.warn(`! Project "${p.owner}/${p.name}" was not found on GitHub; its card uses config.json only.`);
    });
  }

  const cal = u.contributionsCollection.contributionCalendar;
  const calendar = cal.weeks.flatMap((w) =>
    w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, level: LEVEL[d.contributionLevel] ?? 0 })),
  );

  return {
    sample: false,
    login: u.login,
    name: u.name,
    stats: {
      commits: u.contributionsCollection.totalCommitContributions,
      prs: u.pullRequests.totalCount,
      issues: u.issues.totalCount,
      stars: repos.reduce((s, r) => s + r.stargazerCount, 0),
      repos: repoCount,
    },
    languages: [...sizes.values()].sort((a, b) => b.size - a.size),
    calendar,
    total: cal.totalContributions,
    streak: streaks(calendar),
    projects: projects.map((p) => {
      const r = found[`${p.owner}/${p.name}`];
      return {
        owner: p.owner,
        name: p.name,
        description: p.description ?? r?.description ?? '',
        language: r?.primaryLanguage?.name ?? p.language ?? null,
        languageColor: r?.primaryLanguage?.color ?? null,
        stars: r?.stargazerCount ?? 0,
        forks: r?.forkCount ?? 0,
      };
    }),
  };
}

export function streaks(days) {
  let longest = { len: 0, start: null, end: null };
  let run = 0;
  let start = null;
  for (const d of days) {
    if (d.count > 0) {
      if (run === 0) start = d.date;
      run++;
      if (run > longest.len) longest = { len: run, start, end: d.date };
    } else run = 0;
  }
  // Today still counts as "in progress", so a streak that ended yesterday is current.
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;
  let current = 0;
  while (i >= 0 && days[i].count > 0) {
    current++;
    i--;
  }
  return { longest, current };
}

const SAMPLE_LANGS = [
  ['TypeScript', '#3178c6', 38],
  ['JavaScript', '#f1e05a', 22],
  ['Python', '#3572A5', 14],
  ['CSS', '#663399', 9],
  ['HTML', '#e34c26', 7],
  ['Go', '#00ADD8', 6],
  ['Shell', '#89e051', 4],
];

function sampleData(cfg, login, today) {
  const r = rng(`sample:${login}`);
  const end = new Date(`${today}T00:00:00Z`);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 364 - end.getUTCDay());
  const calendar = [];
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const wd = d.getUTCDay();
    const busy = wd === 0 || wd === 6 ? 0.3 : 0.72;
    calendar.push({ date: d.toISOString().slice(0, 10), count: r() < busy ? 1 + Math.floor(r() ** 2 * 14) : 0 });
  }
  // One clear three-week streak a few months back.
  const s = calendar.length - 130;
  for (let i = s; i < s + 23; i++) calendar[i].count ||= 1 + Math.floor(r() * 6);
  calendar[s - 1].count = 0;
  calendar[s + 23].count = 0;
  for (const i of [calendar.length - 1, calendar.length - 2, calendar.length - 3, calendar.length - 4]) calendar[i].count ||= 2;

  const nonzero = calendar.map((d) => d.count).filter(Boolean).sort((a, b) => a - b);
  const q = (p) => nonzero[Math.floor(p * (nonzero.length - 1))];
  const [q1, q2, q3] = [q(0.25), q(0.5), q(0.75)];
  for (const d of calendar) d.level = d.count === 0 ? 0 : d.count <= q1 ? 1 : d.count <= q2 ? 2 : d.count <= q3 ? 3 : 4;

  const total = calendar.reduce((a, d) => a + d.count, 0);
  return {
    sample: true,
    login: isPlaceholder(login) ? 'your-username' : login,
    name: cfg.name,
    stats: { commits: Math.round(total * 0.78), prs: 64, issues: 27, stars: 138, repos: 26 },
    languages: SAMPLE_LANGS.map(([name, color, size]) => ({ name, color, size })),
    calendar,
    total,
    streak: streaks(calendar),
    projects: projectList(cfg, login).map((p, i) => ({
      owner: p.owner,
      name: p.name,
      description: p.description ?? '',
      language: p.language ?? SAMPLE_LANGS[i % SAMPLE_LANGS.length][0],
      languageColor: SAMPLE_LANGS.find(([n]) => n === (p.language ?? SAMPLE_LANGS[i % SAMPLE_LANGS.length][0]))?.[1] ?? null,
      stars: [48, 23, 12, 7][i] ?? 3,
      forks: [9, 4, 2, 1][i] ?? 0,
    })),
  };
}
