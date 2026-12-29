const {
  ActionRowBuilder, StringSelectMenuBuilder, ModalBuilder,
  TextInputBuilder, TextInputStyle, MessageFlags,
} = require('discord.js');
const { db, save } = require('../db');

const LEADERSHIP_ROLE = '1586516620220567764';
const DISTRICT_ROLE = '1586516266754248755';
const LOG_CHANNEL = '1587035153165975582';
const STAFF_CHAT = '1586937255312892006';
const RETRY_MS = 3 * 60 * 1000;

const TYPES = {
  warning: 'Warning', strike: 'Strike', demotion: 'Demotion',
  termination: 'Termination', suspension: 'Suspension',
};

const command = {
  name: 'movement',
  description: 'Issue a promotion or infraction',
  options: [{ type: 6, name: 'member', description: 'Who is this movement for?', required: true }],
};

const allowed = (member) =>
  member.roles.cache.has(LEADERSHIP_ROLE) || member.roles.cache.has(DISTRICT_ROLE);

const menu = (id, placeholder, options) =>
  new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).addOptions(options));

const field = (id, label, style, max) =>
  new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style)
      .setMaxLength(max).setRequired(true));

// Stops typed backticks from breaking the code box.
const clean = (text) => text.replace(/`/g, "'").trim();

function buildEmbed(kind, { reason, position, type }, signer) {
  if (kind === 'promo') {
    return {
      title: 'Promotion',
      color: 0x1f8b4c,
      description: `Greetings,\n\nYou have been promoted in Clearwater High School. Clearwater has seen your dedication to our school and your leadership skills, and this promotion serves as a reward for great work.\n\n\`\`\`\nReason: ${reason}\nNew Position: ${position}\n\`\`\`\nCongratulations on your promotion.\n\n*Signed,\n${signer}*`,
      timestamp: new Date().toISOString(),
    };
  }
  return {
    title: 'Infraction',
    color: 0xc0392b,
    description: `Hello! You have been issued a **${TYPES[type]}** at Clearwater High School for the reasons stated below. We thank you for the dedication and work that you contributed to the community, but your behavior will not be accepted.\n\n\`\`\`\nReason: ${reason}\n\`\`\`\nInfractions are taken seriously and are investigated closely, which means that this is not appealable or revocable. Again, thank you for your contribution to the community.\n\n*Signed,\n${signer}*`,
    timestamp: new Date().toISOString(),
  };
}

/* ---------- Direct message queue (kept in the database, so it survives restarts) ---------- */
const sending = new Set();

async function deliver(client, item) {
  if (sending.has(item.id)) return false;
  sending.add(item.id);
  try {
    const user = await client.users.fetch(item.userId);
    await user.send({ embeds: [item.embed] });
    db.dmQueue = db.dmQueue.filter((q) => q.id !== item.id);
    save();
    return true;
  } catch (e) {
    console.error(`DM to ${item.userId} failed, will retry:`, e.message);
    // 50007 = direct messages are closed. The reminder is only posted once.
    if (e.code === 50007 && !item.notified) {
      try {
        const chat = await client.channels.fetch(STAFF_CHAT);
        await chat.send({
          content: `<@${item.userId}>, please open your direct messages. You have a message from Clearwater High School waiting.`,
          allowedMentions: { users: [item.userId] },
        });
        item.notified = true;
        save();
      } catch (err) {
        console.error('Could not post in staff chat:', err.message);
      }
    }
    return false;
  } finally {
    sending.delete(item.id);
  }
}

function startQueue(client) {
  const run = async () => {
    for (const item of [...(db.dmQueue || [])]) await deliver(client, item);
  };
  run();
  setInterval(run, RETRY_MS);
}

/* ---------- Interactions ---------- */
async function handle(i) {
  const isCommand = i.isChatInputCommand() && i.commandName === 'movement';
  const isOurs = i.customId?.startsWith('mv:');
  if (!isCommand && !isOurs) return false;

  const deny = (content) => i.reply({ content, flags: MessageFlags.Ephemeral });
  if (!allowed(i.member)) {
    await deny('You do not have permission to use this.');
    return true;
  }

  if (isCommand) {
    const target = i.options.getUser('member');
    if (target.bot) {
      await deny('You cannot issue a movement to a bot.');
      return true;
    }
    await i.reply({
      content: `Which movement would you like to do for <@${target.id}>?`,
      components: [menu(`mv:kind:${target.id}`, 'Choose a movement', [
        { label: 'Promotion', value: 'promo' },
        { label: 'Infraction', value: 'infraction' },
      ])],
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  const [, step, targetId, type] = i.customId.split(':');

  if (i.isStringSelectMenu()) {
    const value = i.values[0];
    if (step === 'kind' && value === 'infraction') {
      await i.update({
        content: `Choose the infraction type for <@${targetId}>.`,
        components: [menu(`mv:type:${targetId}`, 'Infraction type',
          Object.entries(TYPES).map(([v, label]) => ({ label, value: v })))],
      });
    } else if (step === 'kind') {
      await i.showModal(new ModalBuilder().setCustomId(`mv:promo:${targetId}`).setTitle('Promotion')
        .addComponents(
          field('reason', 'Reason', TextInputStyle.Paragraph, 1000),
          field('position', 'New position', TextInputStyle.Short, 100)));
    } else {
      await i.showModal(new ModalBuilder().setCustomId(`mv:inf:${targetId}:${value}`)
        .setTitle(`Infraction: ${TYPES[value]}`)
        .addComponents(field('reason', 'Reason', TextInputStyle.Paragraph, 1000)));
    }
    return true;
  }

  if (i.isModalSubmit()) {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const signer = i.member.roles.cache.has(DISTRICT_ROLE) ? "The District's Office" : 'Campus Leadership';
    const embed = buildEmbed(step, {
      reason: clean(i.fields.getTextInputValue('reason')),
      position: step === 'promo' ? clean(i.fields.getTextInputValue('position')) : '',
      type,
    }, signer);

    const item = { id: i.id, userId: targetId, embed };
    (db.dmQueue ||= []).push(item);
    save();

    let logged = true;
    try {
      const log = await i.client.channels.fetch(LOG_CHANNEL);
      await log.send({
        content: `Issued to <@${targetId}> by <@${i.user.id}>`,
        embeds: [embed],
        allowedMentions: { parse: [] },
      });
    } catch (e) {
      logged = false;
      console.error('Could not post to the log channel:', e.message);
    }

    const sent = await deliver(i.client, item);
    await i.editReply(
      (sent ? 'Sent to their direct messages.' : 'Could not message them yet. I will retry every 3 minutes.')
      + (logged ? '' : ' The log channel post failed, so check my permissions there.'));
  }
  return true;
}

module.exports = { command, handle, startQueue };