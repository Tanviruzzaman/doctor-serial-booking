import 'package:flutter/material.dart';

import 'api.dart';
import 'screens/doctors_screen.dart';
import 'screens/login_screen.dart';
import 'screens/my_bookings_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Api.instance.restore();
  runApp(const DoctorSerialApp());
}

class DoctorSerialApp extends StatefulWidget {
  const DoctorSerialApp({super.key});

  @override
  State<DoctorSerialApp> createState() => _DoctorSerialAppState();
}

class _DoctorSerialAppState extends State<DoctorSerialApp> {
  bool _loggedIn = Api.instance.loggedIn;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Doctor Serial',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF0F766E)),
        useMaterial3: true,
      ),
      home: _loggedIn
          ? HomeScreen(onLogout: () => setState(() => _loggedIn = false))
          : LoginScreen(onLoggedIn: () => setState(() => _loggedIn = true)),
    );
  }
}

/// Bottom navigation: find a doctor, and my bookings.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.onLogout});
  final VoidCallback onLogout;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _tab = 0;
  final _bookingsKey = GlobalKey<MyBookingsScreenState>();

  Future<void> _logout() async {
    await Api.instance.logout();
    widget.onLogout();
  }

  @override
  Widget build(BuildContext context) {
    final isPatient = Api.instance.user?['role'] == 'patient';
    return Scaffold(
      appBar: AppBar(
        title: Text(_tab == 0 ? 'Find a doctor' : 'My bookings'),
        actions: [
          IconButton(tooltip: 'Log out', icon: const Icon(Icons.logout), onPressed: _logout),
        ],
      ),
      body: !isPatient
          ? const Center(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text('This app is for patients. Staff, doctors and admins use the website.',
                    textAlign: TextAlign.center),
              ),
            )
          : IndexedStack(
              index: _tab,
              children: [const DoctorsScreen(), MyBookingsScreen(key: _bookingsKey)],
            ),
      bottomNavigationBar: isPatient
          ? NavigationBar(
              selectedIndex: _tab,
              onDestinationSelected: (i) {
                setState(() => _tab = i);
                if (i == 1) _bookingsKey.currentState?.reload();
              },
              destinations: const [
                NavigationDestination(icon: Icon(Icons.search), label: 'Doctors'),
                NavigationDestination(icon: Icon(Icons.confirmation_number_outlined), label: 'My bookings'),
              ],
            )
          : null,
    );
  }
}
