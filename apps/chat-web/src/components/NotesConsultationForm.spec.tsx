import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CONVERSATION_COPY } from '../constants/copy';
import { NotesConsultationForm } from './NotesConsultationForm';

describe('NotesConsultationForm classification filters', () => {
  it('should submit optional teacher, term cut, and date range filters when provided', () => {
    const onSubmit = vi.fn().mockResolvedValue(true);

    render(
      <NotesConsultationForm
        question="What did we cover?"
        onQuestionChange={vi.fn()}
        onSubmit={onSubmit}
        isConsulting={false}
      />,
    );

    fireEvent.change(screen.getByLabelText(CONVERSATION_COPY.CONSULT_FILTER_TEACHER_LABEL), {
      target: { value: 'Perez' },
    });
    fireEvent.change(screen.getByLabelText(CONVERSATION_COPY.CONSULT_FILTER_TERM_CUT_LABEL), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByLabelText(CONVERSATION_COPY.CONSULT_FILTER_FROM_LABEL), {
      target: { value: '2026-09-01' },
    });
    fireEvent.change(screen.getByLabelText(CONVERSATION_COPY.CONSULT_FILTER_TO_LABEL), {
      target: { value: '2026-09-30' },
    });
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.CONSULT_BUTTON }));

    expect(onSubmit).toHaveBeenCalledWith({
      question: 'What did we cover?',
      teacherName: 'Perez',
      termCut: 2,
      createdFrom: '2026-09-01',
      createdTo: '2026-09-30',
    });
  });
});
