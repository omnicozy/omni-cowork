export type ChannelDef = {
  slug: string;
  name: string;
  description: string;
  /** Brand color for the initial tile. */
  color: string;
};

export const CHANNELS: ChannelDef[] = [
  { slug: "slack", name: "Slack", description: "Answer in channels and threads when @-mentioned", color: "#4A154B" },
  { slug: "github", name: "GitHub", description: "Answer in issue and pull request comment threads", color: "#24292F" },
  { slug: "linear", name: "Linear", description: "Answer in issue comments and work on assigned issues", color: "#5E6AD2" },
  { slug: "telegram", name: "Telegram", description: "Answer in groups your bot is added to", color: "#229ED9" },
  { slug: "teams", name: "Microsoft Teams", description: "Answer in Teams channels and chats when @-mentioned", color: "#5059C9" },
  { slug: "google-chat", name: "Google Chat", description: "Answer in spaces when @-mentioned", color: "#188038" },
  { slug: "whatsapp", name: "WhatsApp", description: "Answer everyone who messages your business number", color: "#25D366" },
  { slug: "x", name: "X", description: "Answer public mentions and DMs from your account", color: "#000000" },
];
