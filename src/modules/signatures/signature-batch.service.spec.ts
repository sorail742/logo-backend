import { signatureBatchInputSchema } from './signature-batch.service';

const member = { fullName: 'Aïssatou Diallo', jobTitle: '', email: '', phone: '' };
const input = (members: unknown[]) => ({
  signatureId: '00000000-0000-4000-8000-000000000000',
  templateId: 'classic',
  members,
});

describe('entrée de tâche signatures en lot', () => {
  it('accepte 500 membres, refuse 501', () => {
    expect(signatureBatchInputSchema.safeParse(input(Array(500).fill(member))).success).toBe(true);
    expect(signatureBatchInputSchema.safeParse(input(Array(501).fill(member))).success).toBe(false);
  });

  it('refuse les champs plus longs que ceux de l’import CSV', () => {
    expect(
      signatureBatchInputSchema.safeParse(input([{ ...member, fullName: 'a'.repeat(81) }])).success,
    ).toBe(false);
    expect(
      signatureBatchInputSchema.safeParse(input([{ ...member, phone: '6'.repeat(31) }])).success,
    ).toBe(false);
  });
});
