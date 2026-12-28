/** The client returns a refusal as a plain object. As a real Error its message reaches the person, and the code is kept. */
export const databaseError = (error: { message: string; code?: string }): Error => Object.assign(new Error(error.message), error)
