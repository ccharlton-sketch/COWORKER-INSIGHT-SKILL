/** Two-month range calendar, split into its own file so the date library loads only when the period picker opens. */
import type { ComponentProps } from 'react';
import { Calendar } from '@/components/ui/calendar';

export default function RangeCalendar(props: ComponentProps<typeof Calendar>) {
  return <Calendar {...props} />;
}
