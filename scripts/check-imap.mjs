import * as imapflow from "imapflow";
const ImapFlow = imapflow.ImapFlow ?? imapflow.default?.ImapFlow;
const c = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true,
  auth: { user: process.env.GMAIL_IMAP_USER, pass: process.env.GMAIL_APP_PASSWORD }, logger: false });
await c.connect();
const lock = await c.getMailboxLock("INBOX");
try {
  console.log("INBOX total messages:", c.mailbox.exists);
  const unread = (await c.search({ seen: false }, { uid: true })) || [];
  console.log("INBOX unread:", unread.length);
} finally { lock.release(); }
await c.logout();
console.log("✓ IMAP auth OK");
