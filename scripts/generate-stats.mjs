import fs from 'node:fs';
import path from 'node:path';

const USERNAME = process.env.GITHUB_USERNAME || 'yundabei';
const TOKEN = process.env.GH_STATS_TOKEN || process.env.GITHUB_TOKEN || '';

const QUERY = `
query($login: String!) {
  user(login: $login) {
    createdAt
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false) {
      nodes {
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node { name }
          }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
      }
    }
  }
}
`;

const LANG_COLORS = {
  TypeScript: '#3b82f6',
  JavaScript: '#e5b822',
  Vue: '#41b883',
  CSS: '#19b8a9',
  HTML: '#e06c60',
  Astro: '#eb8242',
  Python: '#5b82cc',
  Rust: '#c8724b',
  Go: '#2bb5c0',
};

const THEMES = {
  light: {
    bg: '#faf8f3',
    border: '#e5dfd3',
    divider: '#eae4d8',
    text: '#5c4632',
    textSub: '#8e7f6d',
    accent: '#18a89c',
    track: '#ede8dc',
  },
  dark: {
    bg: '#161b19',
    border: '#2c3531',
    divider: '#262f2b',
    text: '#ebe3d3',
    textSub: '#9a9386',
    accent: '#2dd4c4',
    track: '#252e2a',
  },
};

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function fetchStats() {
  const inputFlagIdx = process.argv.indexOf('--input');
  if (inputFlagIdx !== -1 && process.argv[inputFlagIdx + 1]) {
    const raw = fs.readFileSync(process.argv[inputFlagIdx + 1], 'utf8');
    return JSON.parse(raw).data.user;
  }
  if (!TOKEN) {
    throw new Error('Missing GITHUB_TOKEN (or pass --input <json-file>).');
  }
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': 'yundabei-profile-stats',
    },
    body: JSON.stringify({ query: QUERY, variables: { login: USERNAME } }),
  });
  if (!res.ok) {
    throw new Error(`GitHub GraphQL error: ${res.status} ${await res.text()}`);
  }
  const json = await res.json();
  if (json.errors) {
    throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
  }
  return json.data.user;
}

function summarize(user) {
  const repos = user.repositories?.nodes || [];
  let stars = 0;
  const langBytes = new Map();

  for (const repo of repos) {
    stars += repo.stargazerCount || 0;
    for (const edge of repo.languages?.edges || []) {
      const name = edge.node.name;
      if (['Batchfile', 'PowerShell', 'Shell'].includes(name)) continue;
      langBytes.set(name, (langBytes.get(name) || 0) + edge.size);
    }
  }

  const totalBytes = [...langBytes.values()].reduce((a, b) => a + b, 0) || 1;
  const topLangs = [...langBytes.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([name, size]) => ({
      name,
      pct: Math.max(0.1, (size / totalBytes) * 100),
      color: LANG_COLORS[name] || '#18a89c',
    }));

  const cc = user.contributionsCollection;
  return {
    stars,
    contribs: cc.contributionCalendar.totalContributions || 0,
    commits: cc.totalCommitContributions || 0,
    prs: cc.totalPullRequestContributions || 0,
    since: new Date(user.createdAt).getUTCFullYear(),
    topLangs,
    updated: new Date().toISOString().slice(0, 10),
  };
}

function renderSvg(stats, mode) {
  const t = THEMES[mode];
  const barX = 368;
  const barY = 58;
  const barW = 324;
  const barH = 8;

  let cursor = barX;
  const segments = stats.topLangs.map((lang) => {
    const w = Math.max(4, Math.round((lang.pct / 100) * barW));
    const el = `<rect x="${cursor}" y="${barY}" width="${w}" height="${barH}" fill="${lang.color}"/>`;
    cursor += w;
    return el;
  });

  const legend = stats.topLangs
    .map((lang, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 368 + col * 168;
      const y = 84 + row * 24;
      return `
      <g transform="translate(${x}, ${y})">
        <circle cx="5" cy="6" r="4" fill="${lang.color}"/>
        <text x="16" y="10" class="f" font-size="12" font-weight="600" fill="${t.text}">${escapeXml(lang.name)}</text>
        <text x="148" y="10" text-anchor="end" class="f" font-size="11.5" font-weight="500" fill="${t.textSub}">${lang.pct.toFixed(1)}%</text>
      </g>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="142" viewBox="0 0 720 142" fill="none" role="img" aria-label="Joy Ju GitHub Stats">
  <defs>
    <clipPath id="simple-bar-${mode}">
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="4"/>
    </clipPath>
    <style>
      .f { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif; }
    </style>
  </defs>

  <rect x="1" y="1" width="718" height="140" rx="14" fill="${t.bg}" stroke="${t.border}" stroke-width="1.2"/>

  <!-- Left: GitHub Stats -->
  <text x="28" y="34" class="f" font-size="12.5" font-weight="700" fill="${t.text}">GitHub Stats</text>
  <text x="320" y="34" text-anchor="end" class="f" font-size="11" fill="${t.textSub}">Since ${stats.since}</text>

  <g transform="translate(28, 54)">
    <text x="0" y="16" class="f" font-size="20" font-weight="700" fill="${t.text}">${stats.contribs}</text>
    <text x="0" y="34" class="f" font-size="11.5" fill="${t.textSub}">Contributions</text>

    <text x="108" y="16" class="f" font-size="20" font-weight="700" fill="${t.text}">${stats.stars}</text>
    <text x="108" y="34" class="f" font-size="11.5" fill="${t.textSub}">Stars</text>

    <text x="192" y="16" class="f" font-size="20" font-weight="700" fill="${t.text}">${stats.commits}</text>
    <text x="192" y="34" class="f" font-size="11.5" fill="${t.textSub}">Commits</text>

    <text x="268" y="16" class="f" font-size="20" font-weight="700" fill="${t.text}">${stats.prs}</text>
    <text x="268" y="34" class="f" font-size="11.5" fill="${t.textSub}">PRs</text>
  </g>
  <text x="28" y="120" class="f" font-size="10.5" fill="${t.textSub}">Updated ${escapeXml(stats.updated)} · @yundabei</text>

  <!-- Vertical Divider -->
  <line x1="344" y1="22" x2="344" y2="120" stroke="${t.divider}" stroke-width="1"/>

  <!-- Right: Languages -->
  <text x="368" y="34" class="f" font-size="12.5" font-weight="700" fill="${t.text}">Top Languages</text>
  <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="4" fill="${t.track}"/>
  <g clip-path="url(#simple-bar-${mode})">
    ${segments.join('\n    ')}
  </g>
  ${legend}
</svg>
`;
}

async function main() {
  const user = await fetchStats();
  const stats = summarize(user);
  const outDir = path.resolve(process.cwd(), 'assets');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'stats-light.svg'), renderSvg(stats, 'light'), 'utf8');
  fs.writeFileSync(path.join(outDir, 'stats-dark.svg'), renderSvg(stats, 'dark'), 'utf8');
  console.log('Generated minimalist stats SVGs:', stats.topLangs.map((l) => `${l.name} ${l.pct.toFixed(1)}%`).join(', '));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
