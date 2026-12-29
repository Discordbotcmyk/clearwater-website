// Looks up a Roblox USERNAME (not display name) and gets the avatar headshot.
async function robloxAvatar(userId) {
  try {
    const r = await fetch(
      `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=150x150&format=Png&isCircular=false`
    );
    const j = await r.json();
    const url = j.data?.[0]?.imageUrl || '';
    return /^https:\/\/[a-z0-9-]+\.rbxcdn\.com\//i.test(url) ? url : '';
  } catch {
    return '';
  }
}

async function lookupRoblox(username) {
  try {
    const r = await fetch('https://users.roblox.com/v1/usernames/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usernames: [username], excludeBannedUsers: false }),
    });
    const j = await r.json();
    const u = j.data?.[0];
    if (!u) return null;
    return { id: u.id, name: u.name, avatar: await robloxAvatar(u.id) };
  } catch {
    return null;
  }
}

// Gives a group member their grade role. Returns '' on success, otherwise the reason.
async function setGroupRole(userId, grade) {
  const { ROBLOX_API_KEY: key, ROBLOX_GROUP_ID: group } = process.env;
  const role = process.env[`ROBLOX_ROLE_${grade}`];
  if (!key || !group || !role) return 'group linking is not set up yet.';
  const base = 'https://apis.roblox.com/cloud/v2/';
  const headers = { 'x-api-key': key, 'Content-Type': 'application/json' };
  try {
    const found = await fetch(`${base}groups/${group}/memberships?filter=${encodeURIComponent(`user == 'users/${userId}'`)}`, { headers });
    if (!found.ok) throw new Error(`${found.status} ${await found.text()}`);
    const path = (await found.json()).groupMemberships?.[0]?.path;
    if (!path) return 'join the Roblox group first, then ask the office to set your role.';
    const r = await fetch(`${base}${path}:assignRole`, { method: 'POST', headers, body: JSON.stringify({ role: `groups/${group}/roles/${role}` }) });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    return '';
  } catch (e) {
    console.error('Roblox role error:', e.message);
    return 'Roblox did not accept the request. Please contact the office.';
  }
}

module.exports = { lookupRoblox, robloxAvatar, setGroupRole };