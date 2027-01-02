/**
 * What deleting a dispatch does, as the database does it: stock is counted from dispatched loads only, a linked bill goes
 * with the dispatch, and recorded freight or a payment stops the delete.
 */
export const dispatchDeleteMessage = (status: string | null | undefined, weightMt: number): string =>
  [
    (status || '').toLowerCase() === 'dispatched'
      ? `This permanently deletes the dispatch and puts ${weightMt.toFixed(3)} MT back in stock.`
      : 'This permanently deletes the dispatch. Stock does not change, because this load is not counted as sent out.',
    'An unpaid bill linked to it is deleted too.',
    'A dispatch with freight or a payment recorded cannot be deleted.',
    'This cannot be undone.',
  ].join(' ')
