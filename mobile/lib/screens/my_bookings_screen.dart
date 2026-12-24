import 'package:flutter/material.dart';

import '../api.dart';
import 'queue_screen.dart';

class MyBookingsScreen extends StatefulWidget {
  const MyBookingsScreen({super.key});

  @override
  State<MyBookingsScreen> createState() => MyBookingsScreenState();
}

class MyBookingsScreenState extends State<MyBookingsScreen> {
  List<dynamic>? _items;
  String? _error;

  @override
  void initState() {
    super.initState();
    reload();
  }

  Future<void> reload() async {
    try {
      final list = await Api.instance.get('/appointments/my');
      if (!mounted) return;
      setState(() {
        _items = list as List<dynamic>;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _cancel(Map<String, dynamic> a) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Cancel booking?'),
        content: Text('Serial #${a['serial_no']} with ${a['doctor_name']} on ${a['date']}.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Keep')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Cancel booking')),
        ],
      ),
    );
    if (ok != true) return;
    if (!mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    try {
      await Api.instance.delete('/appointments/${a['id']}');
      reload();
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final today = todayDhaka();
    return RefreshIndicator(
      onRefresh: reload,
      child: _error != null
          ? ListView(children: [Padding(padding: const EdgeInsets.all(24), child: Text(_error!))])
          : _items == null
              ? const Center(child: CircularProgressIndicator())
              : _items!.isEmpty
                  ? ListView(children: const [
                      Padding(padding: EdgeInsets.all(24), child: Text('No bookings yet.')),
                    ])
                  : ListView.builder(
                      itemCount: _items!.length,
                      itemBuilder: (context, i) {
                        final a = _items![i] as Map<String, dynamic>;
                        final upcoming = (a['date'] as String).compareTo(today) >= 0;
                        final canCancel = upcoming && (a['status'] == 'booked' || a['status'] == 'waiting');
                        return Card(
                          margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                          child: ListTile(
                            leading: CircleAvatar(child: Text('${a['serial_no']}')),
                            title: Text(a['doctor_name'] ?? ''),
                            subtitle: Text('${a['date']} · ${statusLabel[a['status']] ?? a['status']}'),
                            onTap: upcoming && a['status'] != 'cancelled'
                                ? () => Navigator.push(context, MaterialPageRoute(
                                      builder: (_) => QueueScreen(
                                        doctorId: a['doctor_id'] as int,
                                        date: a['date'] as String,
                                        doctorName: a['doctor_name'] as String?,
                                      ),
                                    ))
                                : null,
                            trailing: canCancel
                                ? IconButton(
                                    tooltip: 'Cancel',
                                    icon: const Icon(Icons.cancel_outlined),
                                    onPressed: () => _cancel(a),
                                  )
                                : null,
                          ),
                        );
                      },
                    ),
    );
  }
}
