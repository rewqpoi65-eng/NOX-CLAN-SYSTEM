require("dotenv").config();
const {
  Client, GatewayIntentBits, Partials, EmbedBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle,
  SlashCommandBuilder, PermissionFlagsBits
} = require("discord.js");
const Database = require("better-sqlite3");

const required = ["DISCORD_TOKEN", "CLIENT_ID", "GUILD_ID", "PANEL_CHANNEL_ID", "REVIEW_CHANNEL_ID", "APPEALS_CHANNEL_ID"];
for (const key of required) {
  if (!process.env[key] || process.env[key].startsWith("ضع_")) {
    console.error(`إعداد مفقود في ملف .env: ${key}`);
    process.exit(1);
  }
}

const db = new Database("nox.sqlite");
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS clans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slots INTEGER NOT NULL,
  leader_role TEXT NOT NULL,
  deputy_role TEXT NOT NULL,
  assistant_role TEXT NOT NULL,
  member_role TEXT NOT NULL,
  is_open INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clan_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  age TEXT NOT NULL,
  experience TEXT NOT NULL,
  note TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewer_id TEXT,
  review_message_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(clan_id) REFERENCES clans(id)
);
CREATE TABLE IF NOT EXISTS appeals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewer_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(application_id) REFERENCES applications(id)
);
`);

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
  partials: [Partials.Channel]
});

const commands = [
  new SlashCommandBuilder().setName("clan-add").setDescription("إضافة كلان جديد")
    .addStringOption(o => o.setName("name").setDescription("اسم الكلان").setRequired(true))
    .addIntegerOption(o => o.setName("slots").setDescription("عدد اللاعبين المطلوبين").setMinValue(1).setMaxValue(100).setRequired(true))
    .addRoleOption(o => o.setName("leader").setDescription("رتبة قائد الكلان").setRequired(true))
    .addRoleOption(o => o.setName("deputy").setDescription("رتبة نائب القائد").setRequired(true))
    .addRoleOption(o => o.setName("assistant").setDescription("رتبة مساعد النائب").setRequired(true))
    .addRoleOption(o => o.setName("member").setDescription("الرتبة التي يحصل عليها المقبول").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName("clan-open").setDescription("فتح التقديم لكلان")
    .addIntegerOption(o => o.setName("id").setDescription("رقم الكلان").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName("clan-close").setDescription("إغلاق التقديم لكلان")
    .addIntegerOption(o => o.setName("id").setDescription("رقم الكلان").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName("clan-list").setDescription("عرض الكلانات وأعداد المقاعد"),
  new SlashCommandBuilder().setName("clan-panel").setDescription("نشر لوحة الكلانات المفتوحة")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
].map(c => c.toJSON());

function approvedCount(clanId) {
  return db.prepare("SELECT COUNT(*) n FROM applications WHERE clan_id=? AND status='approved'").get(clanId).n;
}
function pendingCount(clanId) {
  return db.prepare("SELECT COUNT(*) n FROM applications WHERE clan_id=? AND status='pending'").get(clanId).n;
}
function clanCard(clan) {
  const approved = approvedCount(clan.id);
  const pending = pendingCount(clan.id);
  const left = Math.max(0, clan.slots - approved - pending);
  return new EmbedBuilder()
    .setColor(clan.is_open && left > 0 ? 0x22c55e : 0x64748b)
    .setTitle(`🏷️ ${clan.name}`)
    .setDescription(`**المقاعد المطلوبة:** ${clan.slots}\n**المقبولون:** ${approved}\n**طلبات قيد المراجعة:** ${pending}\n**المقاعد المتاحة للتقديم:** ${left}\n**الحالة:** ${clan.is_open && left > 0 ? "🟢 التقديم مفتوح" : "🔴 التقديم مغلق"}`)
    .setFooter({ text: `NOX CLAN SYSTEM • Clan ID: ${clan.id}` });
}
function isClanStaff(member, clan) {
  return member.roles.cache.has(clan.leader_role) ||
    member.roles.cache.has(clan.deputy_role) ||
    member.roles.cache.has(clan.assistant_role);
}
function staffLabel(guild, clan) {
  return [clan.leader_role, clan.deputy_role, clan.assistant_role]
    .map(id => `<@&${id}>`).join(" • ");
}
async function refreshPanel() {
  const channel = await client.channels.fetch(process.env.PANEL_CHANNEL_ID);
  if (!channel?.isTextBased()) return;
  const clans = db.prepare("SELECT * FROM clans ORDER BY id").all();
  const embed = new EmbedBuilder().setColor(0x5865f2).setTitle("🏷️ NOX・CLAN FINDER")
    .setDescription(clans.length ? "اختر الكلان الذي ترغب بالتقديم عليه من الأزرار أدناه.\nكل طلب يحتاج موافقة قيادة الكلان." : "لا توجد كلانات مضافة حالياً.")
    .setFooter({ text: "NOX • Clan Recruitment" });
  const rows = [];
  let row = new ActionRowBuilder();
  for (const clan of clans.filter(c => c.is_open && c.slots > approvedCount(c.id) + pendingCount(c.id))) {
    if (row.components.length === 5) { rows.push(row); row = new ActionRowBuilder(); }
    row.addComponents(new ButtonBuilder().setCustomId(`apply:${clan.id}`).setLabel(clan.name.slice(0, 80)).setStyle(ButtonStyle.Primary));
  }
  if (row.components.length) rows.push(row);
  // Publish a fresh panel. Existing messages remain usable but are not edited.
  await channel.send({ embeds: [embed], components: rows.slice(0, 5) });
}

client.once("ready", () => console.log(`NOX bot online as ${client.user.tag}`));

client.on("interactionCreate", async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      const { commandName } = interaction;
      if (commandName === "clan-add") {
        const name = interaction.options.getString("name");
        const slots = interaction.options.getInteger("slots");
        const roles = ["leader", "deputy", "assistant", "member"].map(k => interaction.options.getRole(k));
        const info = db.prepare(`INSERT INTO clans(name,slots,leader_role,deputy_role,assistant_role,member_role)
          VALUES(?,?,?,?,?,?)`).run(name, slots, ...roles.map(r => r.id));
        await interaction.reply({ content: `✅ تمت إضافة **${name}** بنجاح. رقم الكلان: **${info.lastInsertRowid}**`, ephemeral: true });
        return;
      }
      if (commandName === "clan-open" || commandName === "clan-close") {
        const id = interaction.options.getInteger("id");
        const clan = db.prepare("SELECT * FROM clans WHERE id=?").get(id);
        if (!clan) return interaction.reply({ content: "❌ لم أجد كلان بهذا الرقم.", ephemeral: true });
        db.prepare("UPDATE clans SET is_open=? WHERE id=?").run(commandName === "clan-open" ? 1 : 0, id);
        await interaction.reply({ content: `✅ تم ${commandName === "clan-open" ? "فتح" : "إغلاق"} التقديم لكلان **${clan.name}**.`, ephemeral: true });
        return;
      }
      if (commandName === "clan-list") {
        const clans = db.prepare("SELECT * FROM clans ORDER BY id").all();
        if (!clans.length) return interaction.reply({ content: "لا توجد كلانات مضافة حتى الآن.", ephemeral: true });
        return interaction.reply({ embeds: clans.slice(0, 10).map(clanCard), ephemeral: true });
      }
      if (commandName === "clan-panel") {
        await interaction.deferReply({ ephemeral: true });
        await refreshPanel();
        return interaction.editReply("✅ تم نشر لوحة الكلانات في روم التقديم المحدد.");
      }
    }

    if (interaction.isButton() && interaction.customId.startsWith("apply:")) {
      const clanId = Number(interaction.customId.split(":")[1]);
      const clan = db.prepare("SELECT * FROM clans WHERE id=?").get(clanId);
      if (!clan || !clan.is_open || clan.slots <= approvedCount(clanId) + pendingCount(clanId)) {
        return interaction.reply({ content: "هذا الكلان لا يستقبل طلبات حالياً.", ephemeral: true });
      }
      const existing = db.prepare("SELECT id FROM applications WHERE clan_id=? AND user_id=? AND status IN ('pending','approved')").get(clanId, interaction.user.id);
      if (existing) return interaction.reply({ content: "لديك طلب قائم أو عضوية مقبولة في هذا الكلان.", ephemeral: true });
      const modal = new ModalBuilder().setCustomId(`apply-modal:${clanId}`).setTitle(`التقديم على ${clan.name}`.slice(0, 45));
      modal.addComponents(
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("age").setLabel("العمر").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(3)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("experience").setLabel("خبرتك في الفايتات").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(500)),
        new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("note").setLabel("ليش تبي تنضم؟").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(500))
      );
      return interaction.showModal(modal);
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("apply-modal:")) {
      const clanId = Number(interaction.customId.split(":")[1]);
      const clan = db.prepare("SELECT * FROM clans WHERE id=?").get(clanId);
      if (!clan || !clan.is_open || clan.slots <= approvedCount(clanId) + pendingCount(clanId))
        return interaction.reply({ content: "انتهى التقديم لهذا الكلان أو أُغلق.", ephemeral: true });
      const result = db.prepare(`INSERT INTO applications(clan_id,user_id,age,experience,note) VALUES(?,?,?,?,?)`)
        .run(clanId, interaction.user.id, interaction.fields.getTextInputValue("age"),
          interaction.fields.getTextInputValue("experience"), interaction.fields.getTextInputValue("note"));
      const appId = Number(result.lastInsertRowid);
      const reviewChannel = await client.channels.fetch(process.env.REVIEW_CHANNEL_ID);
      const embed = new EmbedBuilder().setColor(0xf59e0b).setTitle(`📨 طلب انضمام جديد #${appId}`)
        .setDescription(`**الكلان:** ${clan.name}\n**المتقدم:** <@${interaction.user.id}>\n**العمر:** ${interaction.fields.getTextInputValue("age")}\n**الخبرة:** ${interaction.fields.getTextInputValue("experience")}\n**سبب الانضمام:** ${interaction.fields.getTextInputValue("note")}\n\n**المخولون بالمراجعة:** ${staffLabel(interaction.guild, clan)}`)
        .setFooter({ text: `Clan ID: ${clan.id} • Application ID: ${appId}` });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`approve:${appId}`).setLabel("قبول").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`reject:${appId}`).setLabel("رفض").setStyle(ButtonStyle.Danger)
      );
      const msg = await reviewChannel.send({ embeds: [embed], components: [row] });
      db.prepare("UPDATE applications SET review_message_id=? WHERE id=?").run(msg.id, appId);
      await interaction.reply({ content: `✅ تم استلام طلبك لكلان **${clan.name}**. انتظر قرار القيادة.`, ephemeral: true });
      await refreshPanel();
      return;
    }

    if (interaction.isButton() && /^(approve|reject):/.test(interaction.customId)) {
      const [action, rawId] = interaction.customId.split(":");
      const appId = Number(rawId);
      const app = db.prepare("SELECT * FROM applications WHERE id=?").get(appId);
      if (!app || app.status !== "pending") return interaction.reply({ content: "تمت معالجة هذا الطلب مسبقاً.", ephemeral: true });
      const clan = db.prepare("SELECT * FROM clans WHERE id=?").get(app.clan_id);
      if (!clan || !isClanStaff(interaction.member, clan))
        return interaction.reply({ content: "هذه الصلاحية لقائد الكلان أو نائبه أو مساعد النائب فقط.", ephemeral: true });
      if (action === "approve") {
        if (approvedCount(clan.id) >= clan.slots) return interaction.reply({ content: "اكتمل العدد المطلوب لهذا الكلان.", ephemeral: true });
        db.prepare("UPDATE applications SET status='approved', reviewer_id=? WHERE id=?").run(interaction.user.id, appId);
        const guildMember = await interaction.guild.members.fetch(app.user_id).catch(() => null);
        if (guildMember) await guildMember.roles.add(clan.member_role).catch(() => null);
        const updated = EmbedBuilder.from(interaction.message.embeds[0]).setColor(0x22c55e).addFields({ name: "النتيجة", value: `✅ مقبول بواسطة ${interaction.user}` });
        await interaction.update({ embeds: [updated], components: [] });
        const user = await client.users.fetch(app.user_id).catch(() => null);
        if (user) {
          const appealRow = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`appeal:${appId}`).setLabel("استئناف القرار").setStyle(ButtonStyle.Secondary));
          await user.send({ content: `تم قبولك في كلان **${clan.name}** في NOX.`, components: [] }).catch(() => null);
        }
        if (approvedCount(clan.id) >= clan.slots) db.prepare("UPDATE clans SET is_open=0 WHERE id=?").run(clan.id);
        await refreshPanel();
      } else {
        db.prepare("UPDATE applications SET status='rejected', reviewer_id=? WHERE id=?").run(interaction.user.id, appId);
        const updated = EmbedBuilder.from(interaction.message.embeds[0]).setColor(0xef4444).addFields({ name: "النتيجة", value: `❌ مرفوض بواسطة ${interaction.user}` });
        await interaction.update({ embeds: [updated], components: [] });
        const user = await client.users.fetch(app.user_id).catch(() => null);
        if (user) {
          const appealRow = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`appeal:${appId}`).setLabel("تقديم استئناف").setStyle(ButtonStyle.Secondary));
          await user.send({ content: `تم رفض طلبك لكلان **${clan.name}**. إذا رغبت، يمكنك تقديم استئناف لإدارة NOX.`, components: [appealRow] }).catch(() => null);
        }
        await refreshPanel();
      }
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith("appeal:")) {
      const appId = Number(interaction.customId.split(":")[1]);
      const app = db.prepare("SELECT * FROM applications WHERE id=? AND user_id=? AND status='rejected'").get(appId, interaction.user.id);
      if (!app) return interaction.reply({ content: "لا يمكن استئناف هذا الطلب.", ephemeral: true });
      const modal = new ModalBuilder().setCustomId(`appeal-modal:${appId}`).setTitle("استئناف قرار الرفض");
      modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId("reason").setLabel("اكتب سبب الاستئناف").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)
      ));
      return interaction.showModal(modal);
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("appeal-modal:")) {
      const appId = Number(interaction.customId.split(":")[1]);
      const app = db.prepare("SELECT * FROM applications WHERE id=? AND user_id=? AND status='rejected'").get(appId, interaction.user.id);
      if (!app) return interaction.reply({ content: "هذا الطلب غير قابل للاستئناف.", ephemeral: true });
      const reason = interaction.fields.getTextInputValue("reason");
      const appeal = db.prepare("INSERT INTO appeals(application_id,user_id,reason) VALUES(?,?,?)").run(appId, interaction.user.id, reason);
      const channel = await client.channels.fetch(process.env.APPEALS_CHANNEL_ID);
      const embed = new EmbedBuilder().setColor(0x8b5cf6).setTitle(`⚖️ استئناف جديد #${appeal.lastInsertRowid}`)
        .setDescription(`**رقم الطلب:** ${appId}\n**المتقدم:** <@${interaction.user.id}>\n**سبب الاستئناف:** ${reason}\n\n**المراجعة:** إدارة NOX`);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`appeal-approve:${appeal.lastInsertRowid}`).setLabel("قبول الاستئناف").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`appeal-reject:${appeal.lastInsertRowid}`).setLabel("رفض الاستئناف").setStyle(ButtonStyle.Danger)
      );
      await channel.send({ embeds: [embed], components: [row] });
      return interaction.reply({ content: "✅ تم إرسال استئنافك إلى إدارة NOX للمراجعة.", ephemeral: true });
    }

    if (interaction.isButton() && /^(appeal-approve|appeal-reject):/.test(interaction.customId)) {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild))
        return interaction.reply({ content: "هذه الصلاحية مخصصة لإدارة NOX فقط.", ephemeral: true });
      const [action, rawId] = interaction.customId.split(":");
      const appealId = Number(rawId);
      const appeal = db.prepare("SELECT * FROM appeals WHERE id=? AND status='pending'").get(appealId);
      if (!appeal) return interaction.reply({ content: "تمت معالجة هذا الاستئناف مسبقاً.", ephemeral: true });
      const app = db.prepare("SELECT * FROM applications WHERE id=?").get(appeal.application_id);
      const clan = db.prepare("SELECT * FROM clans WHERE id=?").get(app.clan_id);
      if (action === "appeal-approve") {
        if (approvedCount(clan.id) + pendingCount(clan.id) >= clan.slots)
          return interaction.reply({ content: "لا توجد مقاعد متاحة حالياً لإعادة فتح الطلب.", ephemeral: true });
        db.prepare("UPDATE appeals SET status='approved', reviewer_id=? WHERE id=?").run(interaction.user.id, appealId);
        db.prepare("UPDATE applications SET status='pending', reviewer_id=NULL WHERE id=?").run(app.id);
        const reviewChannel = await client.channels.fetch(process.env.REVIEW_CHANNEL_ID);
        const reviewEmbed = new EmbedBuilder().setColor(0xf59e0b).setTitle(`📨 طلب معاد للمراجعة #${app.id}`)
          .setDescription(`**الكلان:** ${clan.name}\n**المتقدم:** <@${app.user_id}>\n**العمر:** ${app.age}\n**الخبرة:** ${app.experience}\n**سبب الانضمام:** ${app.note}`);
        const reviewRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`approve:${app.id}`).setLabel("قبول").setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`reject:${app.id}`).setLabel("رفض").setStyle(ButtonStyle.Danger)
        );
        const msg = await reviewChannel.send({ embeds: [reviewEmbed], components: [reviewRow] });
        db.prepare("UPDATE applications SET review_message_id=? WHERE id=?").run(msg.id, app.id);
        const user = await client.users.fetch(appeal.user_id).catch(() => null);
        if (user) await user.send("✅ تم قبول استئنافك، وأُعيد طلبك إلى قيادة الكلان للمراجعة مرة أخرى.").catch(() => null);
        const updated = EmbedBuilder.from(interaction.message.embeds[0]).setColor(0x22c55e).addFields({ name: "القرار النهائي", value: `✅ قُبل الاستئناف بواسطة ${interaction.user}` });
        await interaction.update({ embeds: [updated], components: [] });
      } else {
        db.prepare("UPDATE appeals SET status='rejected', reviewer_id=? WHERE id=?").run(interaction.user.id, appealId);
        const user = await client.users.fetch(appeal.user_id).catch(() => null);
        if (user) await user.send("❌ تمت مراجعة استئنافك ولم تتم الموافقة عليه.").catch(() => null);
        const updated = EmbedBuilder.from(interaction.message.embeds[0]).setColor(0xef4444).addFields({ name: "القرار النهائي", value: `❌ رُفض الاستئناف بواسطة ${interaction.user}` });
        await interaction.update({ embeds: [updated], components: [] });
      }
      return;
    }
  } catch (error) {
    console.error(error);
    if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: "حدث خطأ غير متوقع. أبلغ إدارة NOX.", ephemeral: true }).catch(() => {});
    }
  }
});

client.login(process.env.DISCORD_TOKEN);
