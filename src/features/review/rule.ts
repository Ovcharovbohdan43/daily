/** The rating is asked for once this many tasks are done. */
export const ASK_AFTER = 5;

export interface ReviewState {
  /** Times the app was started, this one included. */
  launches: number;
  /** Tasks done in all. */
  done: number;
  /** Something failed in front of the user since the app started. */
  trouble: boolean;
  asked: boolean;
}

/** PURE. Not on the first launch, not after an error, once. iOS itself limits how often the sheet shows. */
export const shouldAskReview = (s: ReviewState): boolean => !s.asked && !s.trouble && s.launches > 1 && s.done >= ASK_AFTER;
