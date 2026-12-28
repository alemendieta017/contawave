import { redirect } from 'next/navigation';

export default async function TarjetaCuotaRedirectPage({
  params,
}: {
  params: Promise<{ id: string; planId: string }>;
}) {
  const { id, planId } = await params;
  redirect(`/credit-cards/${id}/installments/${planId}`);
}
