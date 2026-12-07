// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.AppearanceSection.saveFailed': 'Não foi possível salvar as configurações de aparência. Tente novamente.',
    'screen.BetFeedDetail.ownerCannotBuy': 'Você administra este mercado, portanto não pode comprar uma posição nele. Essa regra existe porque um oráculo que pudesse comprar o próprio resultado decidiria o resultado.',
    'screen.BetFeedDetail.pendingOracleBody': 'O oráculo do mercado deve publicar o resultado vencedor antes do fim do período de reembolso. Os pagamentos são liquidados automaticamente quando o resultado é registrado; os participantes não precisam enviar uma solicitação.',
    'screen.BetFeedDetail.stakeHelp': 'Quanto comprar deste resultado. O valor compra uma participação no pote, que é redistribuída a cada compra posterior, e os pagamentos são arredondados para baixo. Depois de confirmada, uma posição não pode ser cancelada nem movida para outro resultado.',
    'screen.CreateOrderForm.createError': 'Não foi possível criar a ordem. Verifique os detalhes e tente novamente.',
    'screen.CreateOrderForm.memoSeparatorsError': 'O memorando não pode conter "|" nem ";".',
    'screen.KeyboardSection.resetAllFailed': 'Não foi possível redefinir os atalhos. Tente novamente.',
    'screen.KeyboardSection.resetFailed': 'Não foi possível redefinir este atalho. Tente novamente.',
    'screen.KeyboardSection.saveFailed': 'Não foi possível salvar este atalho. Tente novamente.',
    'screen.ThisWalletSection.passwordChangedBiometricRetireFailed': 'A senha da carteira foi alterada, mas não foi possível desativar o desbloqueio biométrico. Desative-o em Configurações e ative-o novamente com a nova senha.',
    'screen.ThisWalletSection.passwordChangeFailed': 'Não foi possível alterar a senha da carteira.',
    'screen.ThisWalletSection.publicKeyExportFailed': 'Não foi possível exportar as chaves públicas estendidas desta carteira.',
    'screen.receive.qrCopyFailed': 'Não foi possível copiar o código QR. O acesso à área de transferência não está disponível.',
    'screen.receive.qrCopyFallback': 'Não foi possível copiar o código QR, então o link de pagamento foi copiado.',
};

export default messages;
