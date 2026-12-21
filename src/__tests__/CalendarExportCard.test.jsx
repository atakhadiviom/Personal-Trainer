import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import CalendarExportCard from '../components/Dashboard/CalendarExportCard';

const TODAY = new Date(2026, 11, 21, 12, 0, 0); // Monday 21 Dec 2026, noon

const lift = (over = {}) => ({
  name: 'Bench Press',
  sets: 3,
  reps: '8-12',
  rest: '90s',
  ...over
});

const day = (id, label, exercises = [lift()]) => ({ id, label, exercises });

const SCHEDULE = [
  day('day1', 'Upper Body Push', [lift({ name: 'Bench Press', sets: 4, reps: '8-12' })]),
  day('day2', 'Lower Body', [lift({ name: 'Back Squat', sets: 4, reps: '6-8' })]),
  day('day3', 'Pull & Core', [lift({ name: 'Deadlift', sets: 3, reps: '5' })])
];

const renderCard = (props = {}) => {
  const onDownload = vi.fn();
  const view = render(
    <CalendarExportCard
      schedule={SCHEDULE}
      week={1}
      sessionLength="45"
      today={TODAY}
      onDownload={onDownload}
      {...props}
    />
  );
  return { onDownload, ...view };
};

describe('CalendarExportCard', () => {
  it('lists every training day with its default weekday and a dated preview', () => {
    renderCard();

    expect(screen.getByTestId('calendar-export-card')).toBeInTheDocument();
    expect(screen.getByTestId('cal-row-day1')).toHaveTextContent('Upper Body Push');
    expect(screen.getByTestId('cal-row-day2')).toHaveTextContent('Lower Body');
    expect(screen.getByTestId('cal-row-day3')).toHaveTextContent('Pull & Core');

    expect(screen.getByTestId('cal-weekday-day1')).toHaveValue('MO');
    expect(screen.getByTestId('cal-weekday-day2')).toHaveValue('WE');
    expect(screen.getByTestId('cal-weekday-day3')).toHaveValue('FR');

    expect(screen.getByTestId('cal-chip-day1')).toHaveTextContent('Mon 21 Dec · Upper Body Push');
    expect(screen.getByTestId('cal-chip-day2')).toHaveTextContent('Wed 23 Dec · Lower Body');
    expect(screen.getByTestId('cal-chip-day3')).toHaveTextContent('Fri 25 Dec · Pull & Core');

    expect(screen.getByTestId('cal-summary')).toHaveTextContent('12 weeks left · 36 events · 45 min each');
    expect(screen.getByTestId('cal-duration')).toHaveValue(45);
    expect(screen.getByTestId('cal-time')).toHaveValue('18:00');
    expect(screen.getByTestId('cal-download')).toBeEnabled();
  });

  it('blocks duplicate weekdays with an error and re-enables once they differ', () => {
    const { onDownload } = renderCard();

    fireEvent.change(screen.getByTestId('cal-weekday-day2'), { target: { value: 'MO' } });

    expect(screen.getByTestId('cal-error')).toHaveTextContent("Two sessions can't share the same weekday.");
    expect(screen.getByTestId('cal-download')).toBeDisabled();
    expect(screen.queryByTestId('cal-preview')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('cal-download'));
    expect(onDownload).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('cal-weekday-day2'), { target: { value: 'TU' } });

    expect(screen.queryByTestId('cal-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('cal-chip-day2')).toHaveTextContent('Tue 22 Dec · Lower Body');
    expect(screen.getByTestId('cal-download')).toBeEnabled();
  });

  it('shows an error when a weekday is cleared', () => {
    renderCard();

    fireEvent.change(screen.getByTestId('cal-weekday-day1'), { target: { value: '' } });

    expect(screen.getByTestId('cal-error')).toHaveTextContent('Pick a weekday for every training day.');
    expect(screen.getByTestId('cal-download')).toBeDisabled();
  });

  it('passes the chosen start time and duration into the downloaded calendar', () => {
    const { onDownload } = renderCard({ today: new Date(2026, 11, 21, 6, 0, 0) });

    fireEvent.change(screen.getByTestId('cal-time'), { target: { value: '07:30' } });
    fireEvent.change(screen.getByTestId('cal-duration'), { target: { value: '90' } });

    expect(screen.getByTestId('cal-summary')).toHaveTextContent('12 weeks left · 36 events · 90 min each');

    fireEvent.click(screen.getByTestId('cal-download'));

    expect(onDownload).toHaveBeenCalledTimes(1);
    const [ics, fileName] = onDownload.mock.calls[0];
    expect(fileName).toBe('novafit-week-1-training.ics');
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART:20261221T073000');
    expect(ics).toContain('DTEND:20261221T090000');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;COUNT=12');
    expect(ics).toContain('SUMMARY:NovaFit: Upper Body Push');
  });

  it('clamps an out-of-range duration to the supported limits', () => {
    renderCard();

    fireEvent.change(screen.getByTestId('cal-duration'), { target: { value: '999' } });
    expect(screen.getByTestId('cal-summary')).toHaveTextContent('240 min each');

    fireEvent.change(screen.getByTestId('cal-duration'), { target: { value: '1' } });
    expect(screen.getByTestId('cal-summary')).toHaveTextContent('10 min each');
  });

  it('rolls a passed weekday to next week and reflects the new date', () => {
    const { onDownload } = renderCard({ today: new Date(2026, 11, 21, 19, 0, 0) });

    expect(screen.getByTestId('cal-chip-day1')).toHaveTextContent('Mon 28 Dec · Upper Body Push');
    expect(screen.getByTestId('cal-chip-day1')).toHaveClass('next');
    expect(screen.getByTestId('cal-chip-day2')).toHaveTextContent('Wed 23 Dec · Lower Body');
    expect(screen.getByTestId('cal-summary')).toHaveTextContent('12 weeks left · 35 events · 45 min each');

    fireEvent.click(screen.getByTestId('cal-download'));
    const [ics] = onDownload.mock.calls[0];
    expect(ics).toContain('DTSTART:20261228T180000');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;COUNT=11');
  });

  it('counts only the weeks left in the final program week', () => {
    renderCard({ week: 12, today: new Date(2026, 11, 21, 19, 0, 0) });

    expect(screen.queryByTestId('cal-chip-day1')).not.toBeInTheDocument();
    expect(screen.getByTestId('cal-chip-day2')).toBeInTheDocument();
    expect(screen.getByTestId('cal-chip-day3')).toBeInTheDocument();
    expect(screen.getByTestId('cal-summary')).toHaveTextContent('1 week left · 2 events · 45 min each');
    expect(screen.getByTestId('cal-download')).toBeEnabled();
  });

  it('disables download with a note when no future session remains', () => {
    renderCard({ week: 12, today: new Date(2026, 11, 27, 19, 0, 0) });

    expect(screen.getByTestId('cal-none')).toHaveTextContent('No future sessions left in week 12 of 12.');
    expect(screen.getByTestId('cal-download')).toBeDisabled();
  });

  it('shows an empty state and no download button without a schedule', () => {
    renderCard({ schedule: [] });

    expect(screen.getByTestId('cal-empty')).toHaveTextContent('No training days in this week');
    expect(screen.queryByTestId('cal-download')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cal-row-day1')).not.toBeInTheDocument();
  });

  it('resets weekday choices when the schedule changes to a different week', () => {
    const { rerender, onDownload } = renderCard();

    fireEvent.change(screen.getByTestId('cal-weekday-day1'), { target: { value: 'TU' } });
    expect(screen.getByTestId('cal-weekday-day1')).toHaveValue('TU');

    rerender(
      <CalendarExportCard
        schedule={[day('a', 'Alpha'), day('b', 'Beta')]}
        week={2}
        sessionLength="60"
        today={TODAY}
        onDownload={onDownload}
      />
    );

    expect(screen.getByTestId('cal-weekday-a')).toHaveValue('MO');
    expect(screen.getByTestId('cal-weekday-b')).toHaveValue('TH');
    expect(screen.getByTestId('cal-duration')).toHaveValue(60);
    expect(screen.getByTestId('cal-summary')).toHaveTextContent('11 weeks left · 22 events · 60 min each');
  });
});
