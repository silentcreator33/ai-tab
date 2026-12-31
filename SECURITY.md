# Security

**Report a problem** with GitHub's private "Report a vulnerability" button on the Security tab. Please never include a real key.

What this app does to protect you:

- With no password, it only answers your own computer, and won't start on an address others could reach.
- Sign-in stops after 8 wrong tries from one place. When many places guess at once, each gets 2, so you can still get in.
- The pass in your browser can look, but buying asks for the password again. Signing out ends that pass on the server too, so a copy of it stops working.
- Other websites can't press its buttons, and its own page can only run its own code.
- Requests carrying a key go only to the company's fixed address and never follow a redirect.
- A purchase is written down before it is made, works once, and counts against the daily limit even when the answer was unclear.

What it can't do:

- Protect you if someone gets into the server or your secret store. Give each key the least access that works: a Grok management key with read access only can't buy.
- A DeepInfra key that can read billing can also add funds. Set a spending limit with them too.
- The daily limit counts purchases made from this page only.
