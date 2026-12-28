'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { AlertOctagon, Trash2 } from 'lucide-react';
import { DELETE_ACCOUNT_PHRASE, type DeleteAccountRequest } from '@sistema-contable/shared';
import { api } from '../../services/api';
import { useAuth } from '@/context/AuthContext';
import DangerZoneConfirmModal from './DangerZoneConfirmModal';

interface DeleteAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onError?: (error: string) => void;
}

export default function DeleteAccountModal({ isOpen, onClose, onError }: DeleteAccountModalProps) {
  const router = useRouter();
  const { logout } = useAuth();

  return (
    <DangerZoneConfirmModal<DeleteAccountRequest['confirmationPhrase']>
      isOpen={isOpen}
      onClose={onClose}
      onError={onError}
      title="Eliminar cuenta permanentemente"
      titleId="delete-account-title"
      subtitle="Destrucción total irreversible"
      headerIcon={<AlertOctagon className="w-5 h-5" />}
      warningIcon={<Trash2 className="w-4 h-4 shrink-0 mt-0.5" />}
      warningSummary="Esta acción eliminará de forma irreversible y permanente tu cuenta de usuario, tus credenciales y la totalidad de los datos contables almacenados."
      warningItems={[
        { text: 'Tu sesión se cerrará de inmediato.' },
        { text: 'No podrás volver a iniciar sesión con estas credenciales.' },
        { text: 'Todos tus registros contables se perderán para siempre.', bold: true },
      ]}
      confirmationPhrase={DELETE_ACCOUNT_PHRASE as DeleteAccountRequest['confirmationPhrase']}
      submitLabel="Eliminar Cuenta Definitivamente"
      submittingLabel="Eliminando..."
      submittingIcon={<Trash2 className="w-3.5 h-3.5 animate-spin" />}
      fallbackErrorMessage="Error al eliminar la cuenta."
      keepLoadingOnSuccess
      onConfirm={async (payload) => {
        await api.dangerZone.deleteAccount(payload);
        // Revoke refresh cookie and clear auth context state
        await logout();
        router.push('/login');
      }}
    />
  );
}
