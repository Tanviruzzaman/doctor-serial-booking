import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// Address of the backend. Set it when running:
///   flutter run --dart-define=API_BASE=http://192.168.0.105:4000/api
/// The default 10.0.2.2 is the laptop as seen from the Android emulator.
const String apiBase = String.fromEnvironment('API_BASE', defaultValue: 'http://10.0.2.2:4000/api');

class ApiException implements Exception {
  ApiException(this.status, this.code, this.message);
  final int status;
  final String code;
  final String message;
  @override
  String toString() => message;
}

class Api {
  Api._();
  static final Api instance = Api._();

  String? _token;
  Map<String, dynamic>? user;

  bool get loggedIn => _token != null && user != null;

  /// Restores the saved login, if the token is still valid.
  Future<void> restore() async {
    final prefs = await SharedPreferences.getInstance();
    _token = prefs.getString('token');
    if (_token == null) return;
    try {
      user = await get('/me') as Map<String, dynamic>;
    } catch (_) {
      await logout();
    }
  }

  Future<void> _save(Map<String, dynamic> res) async {
    _token = res['token'] as String;
    user = res['user'] as Map<String, dynamic>;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('token', _token!);
  }

  Future<void> login(String phone, String password) async {
    await _save(await post('/login', {'phone': phone, 'password': password}) as Map<String, dynamic>);
  }

  Future<void> register(String name, String phone, String password) async {
    await _save(
      await post('/register', {'name': name, 'phone': phone, 'password': password}) as Map<String, dynamic>,
    );
  }

  Future<void> logout() async {
    _token = null;
    user = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('token');
  }

  Map<String, String> _headers({bool json = false}) => {
        if (_token != null) 'Authorization': 'Bearer $_token',
        if (json) 'Content-Type': 'application/json',
      };

  Future<dynamic> get(String path) => _send(() => http.get(Uri.parse('$apiBase$path'), headers: _headers()));

  Future<dynamic> post(String path, [Object? body]) => _send(() => http.post(
        Uri.parse('$apiBase$path'),
        headers: _headers(json: true),
        body: jsonEncode(body ?? {}),
      ));

  Future<dynamic> delete(String path) =>
      _send(() => http.delete(Uri.parse('$apiBase$path'), headers: _headers()));

  Future<dynamic> _send(Future<http.Response> Function() request) async {
    http.Response res;
    try {
      res = await request().timeout(const Duration(seconds: 15));
    } catch (_) {
      throw ApiException(0, 'NETWORK', 'Cannot reach the server. Check your internet connection.');
    }
    dynamic data;
    try {
      data = jsonDecode(utf8.decode(res.bodyBytes));
    } catch (_) {
      data = null;
    }
    if (res.statusCode >= 400) {
      final map = data is Map ? data : const {};
      throw ApiException(
        res.statusCode,
        (map['error'] ?? 'ERROR').toString(),
        (map['message'] ?? 'Request failed (${res.statusCode})').toString(),
      );
    }
    return data;
  }
}

/// Today's date (YYYY-MM-DD) in Bangladesh time (UTC+6), matching the server.
String todayDhaka([int offsetDays = 0]) {
  final d = DateTime.now().toUtc().add(Duration(hours: 6, days: offsetDays));
  return ymd(d);
}

String ymd(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const statusLabel = {
  'booked': 'Booked',
  'waiting': 'Waiting',
  'in_progress': 'With doctor',
  'done': 'Done',
  'no_show': 'No-show',
  'cancelled': 'Cancelled',
};
