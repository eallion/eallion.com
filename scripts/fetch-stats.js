// fetch-stats.js
require('dotenv').config({ path: '.env.local' });
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// Configuration
const STATS_JSON_PATH = path.join(__dirname, '..', 'assets', 'data', 'stats', 'stats.json');

// Default Values (used when APIs fail)
const DEFAULTS = {
    mastodon_follower: '-1',
    mastodon_following: '366',
    mastodon_statuses: '8827',
    steam_game_owner_count: '149',
    neodb_marked: '415',
    lol_penta: '111',
    github_commits: '2361',
    github_last_commit: '2026-06-04T14:09:56Z',
    github_hash_long: 'e57a3437f8736a11d2edad4892bc9c2d0204c795',
    github_hash_short: 'e57a343',
    github_repo_size: '87524'
};

// API Endpoints & Config
const MASTODON_API_URL = 'https://e5n.cc/api/v1/accounts/111136231674527355/statuses?limit=1&exclude_replies=true&exclude_reblogs=false';
const STEAM_WEB_API_KEY = process.env.STEAM_WEB_API_KEY;
const STEAM_API_URL = `https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/?key=${STEAM_WEB_API_KEY}&steamid=76561197989210276&include_appinfo=true&include_played_free_games=true&format=json`;
const NEODB_API_URL = 'https://neodb.social/api/me/shelf/complete?page=1';
const PENTA_API_URL = 'https://penta.eallion.com/api/pentas/stats';

// Environment Variables
const NEODB_ACCESS_TOKEN = process.env.NEODB_ACCESS_TOKEN;
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;

/**
 * Fetch Mastodon Stats
 */
async function fetchMastodonStats() {
    const response = await fetch(MASTODON_API_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (data && data.length > 0 && data[0].account) {
        return {
            followers: data[0].account.followers_count,
            following: data[0].account.following_count,
            statuses: data[0].account.statuses_count
        };
    }
    throw new Error('unexpected response format');
}

/**
 * Fetch Steam Stats
 */
async function fetchSteamStats() {
    const response = await fetch(STEAM_API_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (data && data.response && data.response.game_count) {
        return data.response.game_count;
    }
    throw new Error('unexpected response format');
}

/**
 * Fetch NeoDB Stats
 */
async function fetchNeoDBStats() {
    const response = await fetch(NEODB_API_URL, {
        headers: {
            'Authorization': `Bearer ${NEODB_ACCESS_TOKEN}`,
            'Content-Type': 'application/json'
        }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (data && data.count !== undefined) {
        return data.count;
    }
    throw new Error('unexpected response format');
}

/**
 * Fetch LoL Penta Stats
 */
async function fetchPentaStats() {
    const response = await fetch(PENTA_API_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (data && typeof data.total === 'number') {
        return data.total;
    }
    throw new Error('unexpected response format');
}

/**
 * Fetch Git Stats
 */
function fetchGitStats() {
    try {
        const commits = execSync('git rev-list --count HEAD').toString().trim();
        const lastCommit = execSync('git log -1 --format=%aI').toString().trim();
        const hashLong = execSync('git rev-parse HEAD').toString().trim();
        const hashShort = execSync('git rev-parse --short=7 HEAD').toString().trim();
        // Calculate repo size in KB (.git)
        // Using du -sk with excludes
        const size = execSync('du -sk .git | cut -f1').toString().trim();

        return {
            commits,
            lastCommit,
            hashLong,
            hashShort,
            size
        };
    } catch (error) {
        console.error('Error fetching Git stats:', error.message);
    }
    return null;
}

async function fetchGitHubStats() {
    const headers = { 'Accept': 'application/vnd.github.v3+json' };
    if (GITHUB_TOKEN) headers['Authorization'] = `Bearer ${GITHUB_TOKEN}`;

    const [commitsRes, repoRes] = await Promise.all([
        fetch('https://api.github.com/repos/eallion/eallion.com/commits?per_page=1', { headers }),
        fetch('https://api.github.com/repos/eallion/eallion.com', { headers }),
    ]);
    if (!commitsRes.ok) throw new Error(`commits API HTTP ${commitsRes.status}`);
    if (!repoRes.ok) throw new Error(`repo API HTTP ${repoRes.status}`);

    const link = commitsRes.headers.get('Link') || '';
    const match = link.match(/page=(\d+)>; rel="last"/);
    if (!match) throw new Error('cannot determine commit count from Link header');
    const total = parseInt(match[1], 10);

    const commits = await commitsRes.json();
    const latest = commits?.[0];
    if (!latest?.sha || !latest?.commit?.committer?.date) {
        throw new Error('unexpected commits response format');
    }

    return {
        commits: total,
        lastCommit: latest.commit.committer.date,
        hashLong: latest.sha,
        hashShort: latest.sha.slice(0, 7),
    };
}

/**
 * Main Function
 */
async function main() {
    console.log('Starting stats fetch...');

    const failed = [];

    const wrap = (name, fn) => fn().then(r => r, err => {
        console.error(`  ✗ ${name}: ${err.message}`);
        failed.push(name);
        return null;
    });

    const [mastodon, steam, neodb, penta, githubStats] = await Promise.all([
        wrap('Mastodon', fetchMastodonStats),
        wrap('Steam', fetchSteamStats),
        wrap('NeoDB', fetchNeoDBStats),
        wrap('Penta', fetchPentaStats),
        wrap('GitHub', fetchGitHubStats),
    ]);

    const gitStats = fetchGitStats();

    const stats = {
        "mastodon_follower": mastodon ? String(mastodon.followers) : DEFAULTS.mastodon_follower,
        "mastodon_following": mastodon ? String(mastodon.following) : DEFAULTS.mastodon_following,
        "mastodon_statuses": mastodon ? String(mastodon.statuses) : DEFAULTS.mastodon_statuses,
        "steam_game_owner_count": steam ? String(steam) : DEFAULTS.steam_game_owner_count,
        "neodb_marked": neodb ? String(neodb) : DEFAULTS.neodb_marked,
        "lol_penta": penta ? String(penta) : DEFAULTS.lol_penta,
        "github_commits": githubStats ? String(githubStats.commits) : (gitStats ? String(gitStats.commits) : DEFAULTS.github_commits),
        "github_last_commit": githubStats ? String(githubStats.lastCommit) : (gitStats ? String(gitStats.lastCommit) : DEFAULTS.github_last_commit),
        "github_hash_long": githubStats ? String(githubStats.hashLong) : (gitStats ? String(gitStats.hashLong) : DEFAULTS.github_hash_long),
        "github_hash_short": githubStats ? String(githubStats.hashShort) : (gitStats ? String(gitStats.hashShort) : DEFAULTS.github_hash_short),
        "github_repo_size": gitStats ? String(gitStats.size) : DEFAULTS.github_repo_size
    };

    // Ensure directory exists
    const dir = path.dirname(STATS_JSON_PATH);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }

    // 输出失败汇总
    if (failed.length > 0) {
        console.log(`\n⚠ ${failed.length} API(s) failed, using fallback values:`);
        failed.forEach(name => console.log(`  - ${name}`));
    } else {
        console.log('\n✓ All APIs OK');
    }

    fs.writeFileSync(STATS_JSON_PATH, JSON.stringify(stats, null, 2));
    console.log('Stats saved to:', STATS_JSON_PATH);
    console.log(stats);
}

main();
