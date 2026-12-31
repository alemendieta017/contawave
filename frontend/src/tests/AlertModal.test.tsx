import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, act } from '@testing-library/react';
import AlertModal from '../components/ui/AlertModal';

describe('AlertModal', () => {
  const onClose = jest.fn();

  beforeEach(() => {
    onClose.mockClear();
  });

  test('no renderiza cuando isOpen es false', () => {
    render(<AlertModal isOpen={false} title="Título" message="Mensaje" onClose={onClose} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  test('renderiza diálogo accesible con título y mensaje', () => {
    render(
      <AlertModal
        isOpen={true}
        title="Error al guardar cambios"
        message="Fallo red"
        onClose={onClose}
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-labelledby', 'alert-modal-title');
    expect(screen.getByText('Error al guardar cambios')).toBeInTheDocument();
    expect(screen.getByText('Fallo red')).toBeInTheDocument();
    expect(screen.getByTestId('alert-modal-close')).toBeInTheDocument();
  });

  test('cierra al pulsar el botón de cierre', () => {
    render(<AlertModal isOpen={true} title="Título" message="Mensaje" onClose={onClose} />);
    fireEvent.click(screen.getByTestId('alert-modal-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('cierra al pulsar Escape', () => {
    render(<AlertModal isOpen={true} title="Título" message="Mensaje" onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('cierra al hacer clic en el backdrop', () => {
    render(<AlertModal isOpen={true} title="Título" message="Mensaje" onClose={onClose} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('no cierra al hacer clic dentro de la tarjeta', () => {
    render(<AlertModal isOpen={true} title="Título" message="Mensaje" onClose={onClose} />);
    const title = screen.getByText('Título');
    act(() => {
      fireEvent.click(title);
    });
    expect(onClose).not.toHaveBeenCalled();
  });
});
