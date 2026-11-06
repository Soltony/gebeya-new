/**
 * The caller's database transaction, passed through application ports
 * without the application layer knowing what it is. Infrastructure stores
 * receive it and run their statements in it (a Prisma transaction client),
 * so writes of two modules (an order and its referral, or its points) stand
 * or fall together.
 */
export type TransactionHandle = object;
