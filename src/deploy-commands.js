require("dotenv").config();
const { REST, Routes, SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const commands = [
  new SlashCommandBuilder().setName("clan-add").setDescription("إضافة كلان جديد")
    .addStringOption(o => o.setName("name").setDescription("اسم الكلان").setRequired(true))
    .addIntegerOption(o => o.setName("slots").setDescription("عدد اللاعبين المطلوبين").setMinValue(1).setMaxValue(100).setRequired(true))
    .addRoleOption(o => o.setName("leader").setDescription("رتبة قائد الكلان").setRequired(true))
    .addRoleOption(o => o.setName("deputy").setDescription("رتبة نائب القائد").setRequired(true))
    .addRoleOption(o => o.setName("assistant").setDescription("رتبة مساعد النائب").setRequired(true))
    .addRoleOption(o => o.setName("member").setDescription("رتبة العضو المقبول").setRequired(true))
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
const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
rest.put(Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID), { body: commands })
  .then(() => console.log("تم تسجيل أوامر NOX بنجاح"))
  .catch(console.error);
