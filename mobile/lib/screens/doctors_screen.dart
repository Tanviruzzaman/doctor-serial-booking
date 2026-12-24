import 'package:flutter/material.dart';

import '../api.dart';
import 'doctor_detail_screen.dart';

class DoctorsScreen extends StatefulWidget {
  const DoctorsScreen({super.key});

  @override
  State<DoctorsScreen> createState() => _DoctorsScreenState();
}

class _DoctorsScreenState extends State<DoctorsScreen> {
  final _search = TextEditingController();
  List<dynamic>? _doctors;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final q = _search.text.trim();
    try {
      final list = await Api.instance.get('/doctors${q.isEmpty ? '' : '?q=${Uri.encodeQueryComponent(q)}'}');
      setState(() {
        _doctors = list as List<dynamic>;
        _error = null;
      });
    } catch (e) {
      setState(() => _error = e.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
          child: TextField(
            controller: _search,
            textInputAction: TextInputAction.search,
            onSubmitted: (_) => _load(),
            decoration: InputDecoration(
              hintText: 'Doctor name or specialty',
              prefixIcon: const Icon(Icons.search),
              border: const OutlineInputBorder(),
              suffixIcon: IconButton(icon: const Icon(Icons.arrow_forward), onPressed: _load),
            ),
          ),
        ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: _load,
            child: _error != null
                ? ListView(children: [Padding(padding: const EdgeInsets.all(24), child: Text(_error!))])
                : _doctors == null
                    ? const Center(child: CircularProgressIndicator())
                    : _doctors!.isEmpty
                        ? ListView(children: const [
                            Padding(padding: EdgeInsets.all(24), child: Text('No doctor found.')),
                          ])
                        : ListView.builder(
                            itemCount: _doctors!.length,
                            itemBuilder: (context, i) {
                              final d = _doctors![i] as Map<String, dynamic>;
                              return Card(
                                margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                                child: ListTile(
                                  leading: const CircleAvatar(child: Icon(Icons.person)),
                                  title: Text(d['name'] ?? ''),
                                  subtitle: Text('${d['specialty'] ?? ''}\n${d['chamber'] ?? ''}'),
                                  isThreeLine: true,
                                  trailing: Text('৳${d['fee'] ?? '-'}'),
                                  onTap: () => Navigator.push(
                                    context,
                                    MaterialPageRoute(builder: (_) => DoctorDetailScreen(doctorId: d['id'] as int)),
                                  ),
                                ),
                              );
                            },
                          ),
          ),
        ),
      ],
    );
  }
}
