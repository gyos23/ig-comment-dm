// Add a keyword = add an object. Matching is case-insensitive and whole-word
// ("plan", "PLAN!", "Plan please" all match; "planner" does not).
export const KEYWORDS = [
  {
    keyword: 'PLAN',
    dm: "Here's your 13-Week Goal Map 👇\nhttps://YOUR-KIT-LINK",
    // Optional public reply on the comment. One is picked at random so replies don't look copy-pasted.
    // Delete this line (or set PUBLIC_REPLY=off in Vercel) to turn it off.
    publicReply: ['Sent you a DM 📩', 'Check your DMs!', 'Just sent it, check your inbox 👀'],
  },
];
