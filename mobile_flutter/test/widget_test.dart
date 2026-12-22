import 'package:flutter_test/flutter_test.dart';
import 'package:tracking_tcg_cards/services/database_service.dart';
import 'package:tracking_tcg_cards/services/voice_card_service.dart';

void main() {
  test('parses join and pair QR deep links cleanly', () {
    final pair = DatabaseService.parseQrPayload(
      'https://trackingtcgcards.web.app/?pair=game123&token=ABC999',
    );
    expect(pair?.type, 'pair');
    expect(pair?.gameId, 'game123');
    expect(pair?.token, 'ABC999');

    final join = DatabaseService.parseQrPayload(
      'https://trackingtcgcards.web.app/?join=A7K9P2',
    );
    expect(join?.type, 'join');
    expect(join?.roomCode, 'A7K9P2');

    final rawCode = DatabaseService.parseQrPayload('a7k9p2');
    expect(rawCode?.type, 'join');
    expect(rawCode?.roomCode, 'A7K9P2');
  });

  test('extracts spoken Yu-Gi-Oh! card commands, pass turn, and ignores chatter', () {
    final c1 = VoiceCardService.extractCommand('Invoco a Mago Oscuro en ataque');
    expect(c1?.type, VoiceCommandType.card);
    expect(c1?.trigger, 'invoco');
    expect(c1?.cardQuery, 'Mago Oscuro');

    final c2 = VoiceCardService.extractCommand(
      'Activo el efecto de Tortuga Electromagnética desde el cementerio',
    );
    expect(c2?.type, VoiceCommandType.card);
    expect(c2?.cardQuery, 'Tortuga Electromagnética');

    final c3 = VoiceCardService.extractCommand('Coloco Fuerza de Espejo boca abajo');
    expect(c3?.type, VoiceCommandType.card);
    expect(c3?.cardQuery, 'Fuerza de Espejo');

    final c4 = VoiceCardService.extractCommand(
      'Invoco Reactor Slime y voy a poner dos fichas en modo defensa',
    );
    expect(c4?.type, VoiceCommandType.card);
    expect(c4?.cardQuery, 'Reactor Slime');

    // Turn pass commands
    expect(VoiceCardService.extractCommand('Paso')?.type, VoiceCommandType.passTurn);
    expect(VoiceCardService.extractCommand('Bueno paso')?.type, VoiceCommandType.passTurn);
    expect(VoiceCardService.extractCommand('Paso turno')?.type, VoiceCommandType.passTurn);
    expect(VoiceCardService.extractCommand('Termino mi turno')?.type, VoiceCommandType.passTurn);
    expect(VoiceCardService.extractCommand('Tu turno')?.type, VoiceCommandType.passTurn);

    // Ordinary conversation without trigger keyword returns null
    expect(VoiceCardService.extractCommand('¿cuántos puntos de vida te quedan?'), isNull);
    expect(VoiceCardService.extractCommand('¿qué pasó ayer en el partido?'), isNull);
    expect(VoiceCardService.extractCommand('invoco a'), isNull);
  });
}
