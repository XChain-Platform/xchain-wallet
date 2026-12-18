import { addEnglish } from '../../store.js';

const messages = {
    'encoding.help': 'How this action is written onto the blockchain. Automatic is what the wallet does today. Pick another only if you need that exact method.',
    'encoding.automaticDescription': 'The wallet picks, as today',
    'encoding.automaticChoice': '(now {encoding})',
    'encoding.opReturn': 'Data output',
    'encoding.opReturnDescription': 'One transaction, up to 80 bytes.',
    'encoding.currentPayloadBytes': '(this send is {bytes})',
    'encoding.p2sh': 'P2SH',
    'encoding.p2shDescription': 'Two transactions.',
    'encoding.p2wsh': 'SegWit (P2WSH)',
    'encoding.p2wshDescription': 'Two transactions, smaller than P2SH.',
    'encoding.multisignDescription': 'One transaction, a little bigger than the 80-byte method.',
    'encoding.taprootDescription': 'Two transactions, cheapest for large actions.',
    'encoding.estimatedSize': 'Estimated size: {size} vB',
    'encoding.reason.pairSigner': "Needs a signer for a second transaction; this account can't.",
    'encoding.reason.hardwarePairSigner': "Needs a signer for a second transaction; your {signer} can't.",
    'encoding.reason.compressedKey': 'Needs a compressed public key.',
    'encoding.reason.taprootChain': "This network can't use Taproot encoding.",
    'encoding.reason.payloadLimit': 'This action is too large for this method.',
    'encoding.summary': '{encoding} encoding',
};

addEnglish(messages);
export default messages;
