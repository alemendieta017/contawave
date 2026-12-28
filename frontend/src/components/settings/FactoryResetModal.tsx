'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { FACTORY_RESET_PHRASE, type FactoryResetRequest } from '@sistema-contable/shared';
import { api } from '../../services/api';
import { useAuth } from '@/context/AuthContext';
import DangerZoneConfirmModal from './DangerZoneConfirmModal';

interface FactoryResetModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onError?: (error: string) => void;
}

export default function FactoryResetModal({
  isOpen,
  onClose,
  onSuccess,
  onError,
}: FactoryResetModalProps) {
  const router = useRouter();
  const { refreshUser } = useAuth();

  return (
    <DangerZoneConfirmModal<FactoryResetRequest['confirmationPhrase']>
      isOpen={isOpen}
      onClose={onClose}
      onError={onError}
      title="Restablecer datos de fábrica"
      titleId="factory-reset-title"
      subtitle="Acción destructiva"
      headerIcon={<RotateCcw className="w-5 h-5" />}
      warningIcon={<AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
      warningSummary="Esta operación eliminará permanentemente todas las transacciones, asientos contables, períodos, presupuestos y cuentas personalizadas."
      warningItems={[
        { text: 'Se restablecerán las cuentas predeterminadas del sistema.' },
        { text: 'Tu cuenta de usuario y credenciales se mantendrán intactas.' },
        { text: 'Esta acción NO se puede deshacer.', bold: true },
      ]}
      confirmationPhrase={FACTORY_RESET_PHRASE as FactoryResetRequest['confirmationPhrase']}
      submitLabel="Restablecer Datos"
      submittingLabel="Restableciendo..."
      submittingIcon={<RotateCcw className="w-3.5 h-3.5 animate-spin" />}
      fallbackErrorMessage="Error al restablecer los datos."
      onConfirm={async (payload, closeModal) => {
        const response = await api.dangerZone.resetData(payload);
        await refreshUser();
        closeModal();
        onSuccess(response.message || 'Datos contables restablecidos de fábrica con éxito.');
        router.push('/onboarding');
      }}
    />
  );
}
