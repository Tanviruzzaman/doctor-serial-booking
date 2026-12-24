import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:doctor_serial/api.dart';
import 'package:doctor_serial/screens/login_screen.dart';

void main() {
  test('ymd pads month and day', () {
    expect(ymd(DateTime(2026, 1, 5)), '2026-01-05');
  });

  testWidgets('login screen validates the phone number', (tester) async {
    await tester.pumpWidget(MaterialApp(home: LoginScreen(onLoggedIn: () {})));
    expect(find.text('Doctor Serial'), findsOneWidget);

    await tester.enterText(find.byType(TextFormField).at(0), '12345');
    await tester.enterText(find.byType(TextFormField).at(1), 'secret1');
    await tester.tap(find.text('Log in'));
    await tester.pump();
    expect(find.text('Enter an 11-digit mobile number'), findsOneWidget);

    await tester.tap(find.text('New patient? Create an account'));
    await tester.pump();
    expect(find.text('Full name'), findsOneWidget);
  });
}
