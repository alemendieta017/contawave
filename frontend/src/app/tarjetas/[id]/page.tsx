import { redirect } from 'next/navigation';

export default async function TarjetaDetailRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/credit-cards/${id}`);
}
