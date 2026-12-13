// Add a keyword = add an object. Matching is case-insensitive and whole-word
// ("plan", "PLAN!", "Plan please" all match; "planning" does not).
export const KEYWORDS = [
  {
    keyword: 'PLAN',
    dm: "Here's your 13-Week Goal Map 👇\nhttps://www.dorianliriano.com/goal-map?utm_source=instagram&utm_medium=social&utm_campaign=ig_comment_dm&utm_content=plan",
    // Optional public reply on the comment. One is picked at random so replies don't look copy-pasted.
    // Delete this line (or set PUBLIC_REPLY=off in Vercel) to turn it off.
    publicReply: ['Sent you a DM 📩', 'Check your DMs!', 'Just sent it, check your inbox 👀'],
  },
  {
    keyword: 'PLANNER',
    dm: "Here's The Best Planner Ever 👇\nhttps://www.dorianliriano.com/product-page/the-best-planner-ever?utm_source=instagram&utm_medium=social&utm_campaign=ig_comment_dm&utm_content=planner",
    publicReply: ['Sent you a DM 📩', 'Check your DMs!', 'Just sent it, check your inbox 👀'],
  },
];
