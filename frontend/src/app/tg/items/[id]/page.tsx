import { ItemScreen } from '@/features/telegram/components/item-screen';

export default async function TelegramItemPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  return <ItemScreen itemId={id} />;
}
