/** What the operator sends a host to fill in the newcomer details. The operator sends it by hand and types the answers in. */
export const hostQuestions = (
  name: string,
): string => `Hi ${name}! People who find you on Turnout often come on their own. A few small answers help them decide. Could you reply when you have a minute? Skip any you like.

1. Food: is it vegetarian only, is there vegetarian food, or is there no food?
2. Is alcohol served?
3. Can someone just watch, or does everyone join in?
4. How do people find you when they arrive? One short line, like "The long table by the yellow lamp. Ask for board games." Everyone can read it, so please leave out phone numbers.
5. What happens when someone comes alone? For example, who says hello, and do they get a partner or a table?

If the place changes from week to week, send me the line for each date. Thank you!`;
