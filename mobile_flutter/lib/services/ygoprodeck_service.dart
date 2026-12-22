import 'dart:convert';
import 'package:firebase_database/firebase_database.dart';
import 'package:http/http.dart' as http;
import '../models/tcg_models.dart';
import 'gemini_ai_service.dart';

class YgoProDeckService {
  static const _base = 'https://db.ygoprodeck.com/api/v7/cardinfo.php';
  static final Map<String, CardData> _memCache = {};

  static Future<List<Map<String, dynamic>>> _fetchEndpoint(
    Map<String, String> params,
  ) async {
    final uri = Uri.parse(_base).replace(queryParameters: params);
    try {
      final res = await http.get(uri).timeout(const Duration(seconds: 10));
      if (res.statusCode != 200) return const [];
      final decoded = jsonDecode(res.body);
      if (decoded is Map<String, dynamic> && decoded['data'] is List) {
        return (decoded['data'] as List)
            .whereType<Map>()
            .map((e) => e.map((k, v) => MapEntry(k.toString(), v)))
            .toList();
      }
    } catch (_) {
      // Network or 400 miss
    }
    return const [];
  }

  static CardData _mapApiCard(Map<String, dynamic> raw) {
    final id = raw['id'].toString();
    final nameEn = (raw['name'] ?? '').toString();
    final images = raw['card_images'] is List ? raw['card_images'] as List : const [];
    final firstImg = images.isNotEmpty && images.first is Map
        ? asStringMap(images.first)
        : <String, dynamic>{};

    final officialUrl = (raw['ygoprodeck_url']?.toString().isNotEmpty ?? false)
        ? raw['ygoprodeck_url'].toString()
        : 'https://ygoprodeck.com/card/?search=${Uri.encodeComponent(id)}';
    final extraUrl =
        'https://www.db.yugioh-card.com/yugiohdb/card_search.action?ope=1&sess=1&rp=10&keyword=${Uri.encodeComponent(nameEn)}&stype=1&request_locale=es';

    // ALWAYS store canonical official API name (never polluted by voice STT!)
    return CardData(
      id: id,
      passcode: id,
      tcg: 'yugioh',
      nameEn: nameEn,
      nameEs: nameEn,
      type: (raw['type'] ?? 'Card').toString(),
      descEn: (raw['desc'] ?? '').toString(),
      descEs: (raw['desc'] ?? '').toString(),
      atk: raw['atk'] != null ? asInt(raw['atk']) : null,
      def: raw['def'] != null ? asInt(raw['def']) : null,
      level: raw['level'] != null ? asInt(raw['level']) : null,
      attribute: raw['attribute']?.toString(),
      race: raw['race']?.toString(),
      archetype: raw['archetype']?.toString(),
      imageUrl: (firstImg['image_url'] ?? '').toString(),
      imageSmallUrl:
          (firstImg['image_url_small'] ?? firstImg['image_url'] ?? '').toString(),
      officialUrl: officialUrl,
      extraUrl: extraUrl,
    );
  }

  static Future<CardData?> _readCache(String passcode) async {
    if (_memCache.containsKey(passcode)) return _memCache[passcode];
    try {
      final snap = await FirebaseDatabase.instance
          .ref('cardCache/yugioh/$passcode')
          .get();
      if (snap.exists && snap.value != null) {
        final card = CardData.fromMap(asStringMap(snap.value));
        _memCache[passcode] = card;
        return card;
      }
    } catch (_) {
      // Ignore cache miss
    }
    return null;
  }

  static Future<String?> getCachedCardSummary(String passcode) async {
    final cached = await _readCache(passcode);
    final summary = cached?.aiSummaryEs?.trim();
    return (summary != null && summary.length > 10) ? summary : null;
  }

  static Future<void> saveCachedCardSummary(
    CardData card,
    String summaryEs,
  ) async {
    final clean = summaryEs.trim();
    if (clean.isEmpty) return;
    final enriched = CardData(
      id: card.id,
      passcode: card.passcode,
      tcg: card.tcg,
      nameEn: card.officialTitle,
      nameEs: card.officialTitle,
      type: card.type,
      descEn: card.descEn,
      descEs: card.descEs,
      atk: card.atk,
      def: card.def,
      level: card.level,
      attribute: card.attribute,
      race: card.race,
      archetype: card.archetype,
      imageUrl: card.imageUrl,
      imageSmallUrl: card.imageSmallUrl,
      officialUrl: card.officialUrl,
      extraUrl: card.extraUrl,
      aiSummaryEs: clean,
    );
    _memCache[card.passcode] = enriched;
    try {
      await FirebaseDatabase.instance
          .ref('cardCache/yugioh/${card.passcode}')
          .update({
        'aiSummaryEs': clean,
        'nameEn': enriched.officialTitle,
        'nameEs': enriched.officialTitle,
      });
    } catch (_) {
      await _writeCache(enriched);
    }
  }

  static Future<void> _writeCache(CardData card) async {
    _memCache[card.passcode] = card;
    try {
      await FirebaseDatabase.instance
          .ref('cardCache/yugioh/${card.passcode}')
          .set(card.toMap());
    } catch (_) {
      // Non-fatal
    }
  }

  static Future<CardData?> _hydrateById(
    int idNum, {
    Map<String, dynamic>? preloaded,
  }) async {
    final passcode = idNum.toString();
    final cached = await _readCache(passcode);
    if (cached != null) return cached;

    final list = preloaded != null
        ? [preloaded]
        : await _fetchEndpoint({'id': passcode});
    if (list.isEmpty) return null;

    final card = _mapApiCard(list.first);
    _writeCache(card);
    return card;
  }

  static Future<CardData?> lookupCard({
    String? passcode,
    String? nameEn,
    String? nameEs,
  }) async {
    if (passcode != null && passcode.isNotEmpty) {
      final digits = passcode.replaceAll(RegExp(r'\D'), '');
      if (digits.length >= 6 && digits.length <= 9) {
        final numId = int.tryParse(digits);
        if (numId != null) {
          final found = await _hydrateById(numId);
          if (found != null) return found;
        }
      }
    }

    if (nameEn != null && nameEn.trim().length > 1) {
      final exact = await _fetchEndpoint({'name': nameEn.trim()});
      if (exact.isNotEmpty) {
        return _hydrateById(
          asInt(exact.first['id']),
          preloaded: exact.first,
        );
      }

      final fuzzy = await _fetchEndpoint({
        'fname': nameEn.trim(),
        'num': '5',
        'offset': '0',
      });
      if (fuzzy.isNotEmpty) {
        return _hydrateById(
          asInt(fuzzy.first['id']),
          preloaded: fuzzy.first,
        );
      }
    }

    if (nameEs != null && nameEs.trim().length > 2) {
      final candidates = await GeminiAiService.translateYgoNameToEnglish(nameEs);
      for (final enCand in candidates) {
        final fuzzy = await _fetchEndpoint({
          'fname': enCand,
          'num': '5',
          'offset': '0',
        });
        if (fuzzy.isNotEmpty) {
          return _hydrateById(
            asInt(fuzzy.first['id']),
            preloaded: fuzzy.first,
          );
        }
      }
    }

    return null;
  }

  static Future<List<CardData>> searchCards(String term) async {
    final cleaned = term.trim();
    if (cleaned.length < 2) return const [];

    if (RegExp(r'^\d{6,9}$').hasMatch(cleaned)) {
      final one = await _hydrateById(int.parse(cleaned));
      return one != null ? [one] : const [];
    }

    final enRes = await _fetchEndpoint({
      'fname': cleaned,
      'num': '10',
      'offset': '0',
    });
    if (enRes.isNotEmpty) {
      return enRes.map((r) => _mapApiCard(r)).toList();
    }

    final candidates = await GeminiAiService.translateYgoNameToEnglish(cleaned);
    for (final enCand in candidates) {
      final res = await _fetchEndpoint({
        'fname': enCand,
        'num': '10',
        'offset': '0',
      });
      if (res.isNotEmpty) {
        return res.map((r) => _mapApiCard(r)).toList();
      }
    }
    return const [];
  }
}
