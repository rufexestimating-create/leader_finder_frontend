type Recipient = { email: string; name: string; company: string };

/** A pasted list or a CSV file: one person per line, "email", "email, name" or "email, name, company" in any order
 * (the email is whichever cell has an @). A header line with "email" in it is skipped. */
export function parseRecipients(text: string): Recipient[] {
  const out: Recipient[] = [];
  for (const raw of text.split(/\r?\n/)) {
    // Empty cells keep their place, so "email,,Company" means no name and a company
    const cells = raw.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ""));
    const email = cells.find((c) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c));
    if (!email) continue;
    const rest = cells.filter((c) => c !== email);
    out.push({ email: email.toLowerCase(), name: rest[0] ?? "", company: rest[1] ?? "" });
  }
  return out;
}
