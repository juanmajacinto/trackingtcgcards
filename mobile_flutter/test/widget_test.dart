import 'package:flutter_test/flutter_test.dart';
import 'package:tracking_tcg_cards/services/database_service.dart';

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
}
