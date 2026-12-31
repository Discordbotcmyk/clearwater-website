const { client } = require('./bot');

const SITE = 'https://clearwater-website-production.up.railway.app/';

// Tells a staff member they have new portal mail. A failure never blocks the mail itself.
async function mailAlert(userId) {
  try {
    const user = await client.users.fetch(userId);
    await user.send({
      embeds: [{ title: 'New Staff Portal Email', color: 0x0b2d5c, description: 'You have received an email to your staff portal at Clearwater High School. Your undivided attention is needed whenever you are available.' }],
      components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Open website', url: SITE }] }],
    });
  } catch (e) {
    console.error(`Mail alert to ${userId} failed:`, e.message);
  }
}

// Sends the acceptance message to the applicant's Discord username. Throws if it cannot.
async function acceptance(username, position) {
  const name = username.trim().replace(/^@/, '').split('#')[0].toLowerCase();
  const guild = await client.guilds.fetch(String(process.env.GUILD_ID).trim());
  const found = await guild.members.search({ query: name, limit: 20 });
  const member = found.find((m) => m.user.username.toLowerCase() === name);
  if (!member) throw new Error(`No server member has the username "${name}".`);
  try {
    await member.send({
      content: `<@${member.id}>`,
      embeds: [{
        color: 0x1f8b4c,
        description: `<:CHS:1586984953101418663> | **Application Accepted.**\n\nGreetings <@${member.id}>,\n\nYour application at Clearwater High School for **${position}** has been accepted. You have already been given your roles. Take a good look around our staff team and please ensure that you log into our staff portal today to set up onboarding.\n\n*Signed,\nSenior Leadership Team*`,
      }],
    });
  } catch (e) {
    throw new Error(e.code === 50007 ? 'Their direct messages are closed. Ask them to open them, then try again.' : 'Discord would not send the message.');
  }
}

module.exports = { mailAlert, acceptance };
