/** Something failed in front of the user since the app started: not the moment to ask for a rating. */
let trouble = false;
export const noteTrouble = () => {
  trouble = true;
};
export const hadTrouble = () => trouble;
