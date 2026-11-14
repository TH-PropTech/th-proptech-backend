import type { FindOperator } from 'typeorm'

/**
 * Mongo `$in` filter. TypeORM's `In()` is translated for SQL drivers only and
 * silently matches nothing on MongoDB, so use this for membership filters.
 */
export function mongoIn<T>(values: readonly T[]): FindOperator<T> {
  return { $in: [...values] } as unknown as FindOperator<T>
}
