// Voices in a chat that aren't members: the user, and the narrator, who says
// what happens rather than what somebody says.
export const HUMAN_ID = "human";
export const NARRATOR_ID = "narrator";
export const OUTSIDERS = [HUMAN_ID, NARRATOR_ID];

export const isOutsider = (personaId: string) => OUTSIDERS.includes(personaId);
