const { Readable } = require('stream');
const { MessageFlags, ChannelType } = require('discord.js');
const {
  joinVoiceChannel, createAudioPlayer, createAudioResource, entersState, VoiceConnectionStatus,
} = require('@discordjs/voice');

const DEV_ID = '1538254562819838002'; // a user ID or a role ID
const HOUR = 60 * 60 * 1000;
let session = null;

const command = {
  name: 'dev-work',
  description: 'Start the development work and break timer in your voice channel',
  options: [{ type: 5, name: 'stop', description: 'Stop the timer and leave the channel', required: false }],
};

async function speak(text) {
  const url = 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q=' + encodeURIComponent(text);
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`TTS request failed with ${res.status}`);
    const audio = Buffer.from(await res.arrayBuffer());
    session?.player.play(createAudioResource(Readable.from([audio])));
  } catch (e) {
    console.error('Could not speak:', e.message);
  }
}

function stop() {
  if (!session) return;
  clearTimeout(session.timer);
  session.player.stop();
  if (session.connection.state.status !== VoiceConnectionStatus.Destroyed) session.connection.destroy();
  session = null;
}

// Hour 1: break starts. Hour 2: break ends. Then it keeps alternating.
function schedule(onBreak) {
  session.timer = setTimeout(async () => {
    await speak(onBreak ? 'Development Break has ended.' : 'Development Break has started.');
    if (session) schedule(!onBreak);
  }, HOUR);
}

async function handle(i) {
  if (!i.isChatInputCommand() || i.commandName !== 'dev-work') return false;
  const reply = (content) => i.reply({ content, flags: MessageFlags.Ephemeral });

  if (i.user.id !== DEV_ID && !i.member.roles.cache.has(DEV_ID)) {
    await reply('You do not have permission to use this.');
    return true;
  }
  if (i.options.getBoolean('stop')) {
    await reply(session ? 'Development timer stopped.' : 'The timer is not running.');
    stop();
    return true;
  }
  const channel = i.member.voice.channel;
  if (!channel || channel.type !== ChannelType.GuildVoice) {
    await reply('Join a voice channel first.');
    return true;
  }

  await i.deferReply({ flags: MessageFlags.Ephemeral });
  stop();
  const connection = joinVoiceChannel({
    channelId: channel.id, guildId: channel.guild.id, adapterCreator: channel.guild.voiceAdapterCreator,
  });
  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
  } catch (e) {
    connection.destroy();
    console.error('Voice connection failed:', e.message);
    await i.editReply('I could not connect to the voice channel. Check my Connect and Speak permissions.');
    return true;
  }

  const player = createAudioPlayer();
  player.on('error', (e) => console.error('Audio error:', e.message));
  connection.subscribe(player);
  session = { connection, player };

  // If the bot is removed from the channel, end the session.
  connection.on(VoiceConnectionStatus.Disconnected, async () => {
    try {
      await Promise.race([
        entersState(connection, VoiceConnectionStatus.Signalling, 5000),
        entersState(connection, VoiceConnectionStatus.Connecting, 5000),
      ]);
    } catch {
      if (session?.connection === connection) stop();
    }
  });

  await speak('Development Work can now start.');
  schedule(false);
  await i.editReply('Development timer started. Use `/dev-work stop:True` to end it.');
  return true;
}

module.exports = { command, handle };
