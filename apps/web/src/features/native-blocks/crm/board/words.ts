import { sayAmount, sayShort } from "@/lib/amounts";
import type { Column, Option, RecordData } from "@/sync/records/types";
import type { Stage } from "@/sync/records/board";
import type { Sums } from "@/sync/records/list";

/** A column of the board, with what its stage is called. */
export type Lane = Stage & { option: Option };

export const counted = (count: number) => count.toLocaleString("en");
export const shortSum = ({ total, currency }: Sums) => sayShort(total, currency);
export const isWorth = ({ total }: Sums) => Number(total) > 0;
/** All of it, for whoever points at the short sum. */
export const wholeSum = ({ total, currency, without_rate: without }: Sums) =>
  sayAmount(total, currency) +
  (without ? `, without ${counted(without)} in a currency that has no rate` : "");
/** What the sum leaves out. */
export const withoutRate = ({ without_rate: without }: Sums) =>
  without ? `${counted(without)} without a rate` : "";
/** "New, 5, €24.1k" */
export const inShort = ({ option, count, sums }: Lane) =>
  [option.name, counted(count), ...(isWorth(sums) ? [shortSum(sums)] : [])].join(", ");
/** What the option is called that a record has in this column, if it has one. */
export const nameIn = (column: Column | undefined, record: RecordData) =>
  column?.is.type === "choice"
    ? column.is.options.find(({ id }) => id === column.read(record))?.name
    : undefined;
/** What stands in it is over, such as a deal that is won. */
export const isEnd = ({ option }: Lane) => !!option.means;
