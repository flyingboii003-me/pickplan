export { auth, db, testConnection } from "./client";
export {
  formatFirestoreErrorMessage,
  handleFirestoreError,
  OperationType,
  type FirestoreErrorInfo,
} from "./errors";
export {
  extractUsernameFromEmail,
  fetchUserProfile,
  mapAuthErrorToIndonesian,
  normalizeUsername,
  registerWithUsername,
  signInWithUsername,
  signOutUser,
  SYNTHETIC_EMAIL_DOMAIN,
  USERNAME_PATTERN,
  usernameToEmail,
  validateUsername,
  type UserProfile,
} from "./auth";
