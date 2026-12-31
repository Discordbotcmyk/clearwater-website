const {
  Client, GatewayIntentBits, ModalBuilder, TextInputBuilder, TextInputStyle,
  ActionRowBuilder, MessageFlags, Events, LabelBuilder, StringSelectMenuBuilder,
} = require('discord.js');
const R = require('./roles');
const movement = require('./movement');
const devwork = require('./devwork');
const { db, save } = require('../db');
const { lookupRoblox, setGroupRole } = require('../roblox');

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildVoiceStates],
});

const JOIN_ROLE = '1586649100911247454';

// Strips stray spaces or quotes from the .env value.
const guildId = () => String(process.env.GUILD_ID || '').replace(/["'\s]/g, '');

// Prints which bot is logged in and which servers it can actually see.
async function logGuildHelp() {
  console.error(`GUILD_ID "${guildId()}" does not match any server this bot is in.`);
  console.error(`Logged in as: ${client.user?.tag || 'not logged in yet'}`);
  try {
    const guilds = await client.guilds.fetch();
    if (!guilds.size) console.error('The bot is not in any server. Invite it first.');
    guilds.forEach((g) => console.error(`  Bot is in: ${g.name} (${g.id})`));
  } catch (e) {
    console.error('Could not list servers:', e.message);
  }
}

async function getGuild() {
  if (!guildId()) throw new Error('GUILD_ID is missing from your .env file.');
  try {
    return await client.guilds.fetch(guildId());
  } catch (e) {
    if (e.code === 10004) await logGuildHelp();
    throw e;
  }
}

// Works out everything a server member is allowed to do from their roles.
function accessFor(member) {
  const has = (id) => Boolean(id) && member.roles.cache.has(id);
  const gradeEntry = Object.entries(R.grades).find(([, id]) => has(id));
  return {
    grade: gradeEntry ? Number(gradeEntry[0]) : null,
    isStudent: Boolean(gradeEntry),
    isTeacher: has(R.instructional),
    isAdmin: has(R.districtTeam) || has(R.campusLeadership),
    isCounselor: has(R.districtTeam) || has(R.guidanceCounselor),
    isOfficeSecretary: has(R.officeSecretary),
    isOfficeManager: has(R.officeManager),
    isOffice: has(R.districtTeam) || has(R.officeSecretary) || has(R.officeManager),
    isDistrict: has(R.districtTeam),
    isDiscipline: R.disciplineTeam.some(has),
    isOpsAP: R.operationsAP.every(has),
    displayName: member.displayName,
  };
}

async function getMemberAccess(userId) {
  let member;
  try {
    const guild = await getGuild();
    member = await guild.members.fetch(userId);
  } catch (e) {
    if (e.code !== 10007) console.error('Could not check member access:', e.message);
    return null; // not in the server, or the server could not be reached
  }
  return accessFor(member);
}

// Every server member who holds at least one staff role (used by the roster refresh).
// Errors are passed on so a failed lookup is not treated as an empty staff list.
async function getStaffMembers() {
  const guild = await getGuild();
  // Read the list in pages over the REST API. members.fetch() is rate limited by Discord's gateway.
  const members = [];
  let after = '0';
  for (;;) {
    const page = await guild.members.list({ limit: 1000, after });
    members.push(...page.values());
    if (page.size < 1000) break;
    after = page.lastKey();
  }
  return members
    .filter((m) => !m.user.bot)
    .map((m) => ({ id: m.id, displayName: m.displayName, access: accessFor(m) }))
    .filter(({ access: a }) => a.isTeacher || a.isAdmin || a.isCounselor || a.isOffice || a.isDistrict || a.isDiscipline || a.isOpsAP);
}

/* ---------- New members ---------- */
client.on(Events.GuildMemberAdd, async (member) => {
  if (member.guild.id !== guildId() || member.user.bot) return;
  try {
    await member.roles.add(JOIN_ROLE);
  } catch (e) {
    console.error('Could not add the join role:', e.message);
  }
  try {
    const id = String(process.env.WELCOME_CHANNEL_ID || '').trim();
    const channel = id ? await member.guild.channels.fetch(id) : member.guild.systemChannel;
    if (!channel) return console.error('No welcome channel. Set WELCOME_CHANNEL_ID.');
    await channel.send({
      content: `Welcome <@${member.id}>! to **<:CHS:1586984953101418663> Clearwater High School**.`,
      allowedMentions: { users: [member.id] },
    });
  } catch (e) {
    console.error('Could not send the welcome message:', e.message);
  }
});

const gradeMenu = () =>
  new LabelBuilder().setLabel('Grade level').setStringSelectMenuComponent(
    new StringSelectMenuBuilder().setCustomId('grade').setPlaceholder('Choose your grade').setRequired(true)
      .addOptions([10, 11, 12].map((g) => ({ label: `${g}th Grade`, value: String(g) }))));

// A text box wrapped in a label, so it can sit beside the grade menu.
const textLabel = (id, label, max, placeholder) =>
  new LabelBuilder().setLabel(label).setTextInputComponent(
    new TextInputBuilder().setCustomId(id).setStyle(TextInputStyle.Short)
      .setMaxLength(max).setPlaceholder(placeholder).setRequired(true));

/* ---------- /registration ---------- */
const cleanName = (v) => {
  const s = String(v || '').trim().slice(0, 40);
  return /^\p{L}[\p{L}'\- ]*$/u.test(s) ? s : '';
};

async function handleRegistration(i) {
  const reply = (content) => i.reply({ content, flags: MessageFlags.Ephemeral });
  const first = cleanName(i.fields.getTextInputValue('first'));
  const last = cleanName(i.fields.getTextInputValue('last'));
  const grade = Number(i.fields.getStringSelectValues('grade')[0]);

  if (!first || !last) return reply('Please enter your first and last name using letters only.');
  if (!R.grades[grade]) {
    console.error(`ROLE_GRADE_${grade} is not set in the environment variables.`);
    return reply('Registration is not set up for that grade yet. Please contact campus leadership.');
  }

  const member = i.member;
  if (Object.values(R.grades).some((id) => id && member.roles.cache.has(id))) {
    return reply('You are already registered. If something is wrong, please contact the school office or a guidance counselor.');
  }

  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const done = (content) => i.editReply(content);
  const rb = await lookupRoblox(i.fields.getTextInputValue('roblox').trim());
  if (!rb) return done('That Roblox username was not found.');
  if (Object.values(db.students).some((s) => s.robloxId === rb.id && s.id !== member.id)) return done('That Roblox account is already registered. Please contact the school office.');

  try {
    await member.roles.add(R.grades[grade]);
  } catch (e) {
    console.error('Could not add grade role:', e.message);
    return done('I could not give you your grade role. Please contact a school campus leadership member.');
  }

  // Same process as the website, so we can write straight to its data.
  db.students[member.id] = { ...(db.students[member.id] || {}), id: member.id, first, last, roleGrade: grade, robloxId: rb.id, robloxUsername: rb.name };
  save();
  const problem = await setGroupRole(rb.id, grade);
  return done((problem ? `Your Roblox group role was not set: ${problem}\n` : 'Your Roblox group role was set.\n') + `You are registered as ${first} ${last} in grade ${grade}. You can now sign in to the Student Portal.`);
}

client.once(Events.ClientReady, async () => {
  console.log(`Bot online as ${client.user.tag}`);
  movement.startQueue(client);
  try {
    const guild = await getGuild();
    console.log(`Connected to server: ${guild.name}`);
    await guild.commands.set([
      { name: 'registration', description: 'Register as a Clearwater High School student' },
      movement.command,
      devwork.command,
    ]);
  } catch (e) {
    console.error('Could not register slash commands:', e.message);
  }
});

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (i.guildId !== guildId()) return;
    if (await movement.handle(i)) return;
    if (await devwork.handle(i)) return;
    if (i.isChatInputCommand() && i.commandName === 'registration') {
      const modal = new ModalBuilder()
        .setCustomId('registration_modal')
        .setTitle('Clearwater High School Registration')
        .addLabelComponents(
          textLabel('first', 'Student first name', 40, 'First name'),
          textLabel('last', 'Student last name', 40, 'Last name'),
          gradeMenu(),
          textLabel('roblox', 'Roblox username', 20, 'Username, not display name')
        );
      return await i.showModal(modal);
    }
    if (i.isModalSubmit() && i.customId === 'registration_modal') return await handleRegistration(i);
  } catch (e) {
    console.error(e);
  }
});

client.login(process.env.BOT_TOKEN).catch((e) => console.error('Bot login failed:', e.message));

module.exports = { client, getMemberAccess, getStaffMembers };
