// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Hojas de vida con garantias en ETH, avales, controversia y pull payments.
contract HojasDeVida is AccessControl, ReentrancyGuard {
    enum EstadoHojaVida {
        Registrada,
        GarantiaDepositada,
        PendienteAvales,
        Certificada,
        Contratada,
        EnEvaluacion,
        EnControversia,
        Aprobada,
        NoApta,
        Fraudulenta,
        Liquidada,
        Cancelada
    }
    enum Resultado {
        Ninguno,
        Satisfactoria,
        NoApta,
        Fraude
    }

    struct HojaVida {
        uint256 id;
        address postulante;
        bytes32 hashDocumento;
        uint32 version;
        EstadoHojaVida estado;
        uint8 avalesValidos;
        uint8 totalInvitados;
        uint256 deposito;
        uint64 vencimientoAvales;
        address contratante;
        uint64 finEvaluacion;
        uint64 finImpugnacion;
        Resultado resultado;
        bool denunciaFalsa;
        uint256 fianzaDenuncia;
        uint256 recompensaReservada;
    }
    struct Aval {
        address garante;
        bool certificado;
        bool depositado;
        uint32 version;
        bytes32 hashCompetencias;
        uint256 monto;
    }
    struct RegistroHistorial {
        EstadoHojaVida estado;
        address actor;
        uint64 timestamp;
    }

    // Eventos
    event IdentidadRegistrada(address indexed wallet, bytes32 identidadHash);
    event HojaVidaRegistrada(uint256 indexed id, address indexed postulante, bytes32 hashDocumento);
    event GarantiaDepositada(uint256 indexed id, address indexed postulante, uint256 monto);
    event GaranteInvitado(uint256 indexed id, address indexed garante);
    event CompetenciasCertificadas(uint256 indexed id, address indexed garante, bytes32 hashDocumento, bytes32 hashCompetencias);
    event AvalRegistrado(uint256 indexed id, address indexed garante, uint256 monto, uint8 avalesValidos);
    event HojaVidaActualizada(uint256 indexed id, bytes32 hashAnterior, bytes32 hashNuevo, uint32 version);
    event EstadoCambiado(uint256 indexed id, EstadoHojaVida anterior, EstadoHojaVida nuevo);
    event PoolFinanciado(address indexed aportante, uint256 monto);
    event ProfesionalContratado(uint256 indexed id, address indexed contratante, uint64 finEvaluacion);
    event EvaluacionRegistrada(uint256 indexed id, address indexed contratante, Resultado resultado, uint64 finImpugnacion);
    event EvaluacionImpugnada(uint256 indexed id, address indexed impugnante, bytes32 hashEvidencia);
    event ControversiaResuelta(uint256 indexed id, address indexed arbitro, bool fraudeConfirmado);
    event GarantiaLiberada(uint256 indexed id, address indexed beneficiario, uint256 monto);
    event PenalizacionEjecutada(uint256 indexed id, address indexed penalizado, uint256 monto);
    event FondosRetirados(address indexed cuenta, uint256 monto);

    // Errores
    error NoVerificado();
    error NoAutorizado();
    error HojaVidaInexistente();
    error EstadoInvalido(uint8 actual);
    error MontoIncorrecto(uint256 esperado, uint256 recibido);
    error HashInvalido();
    error HashNoCoincide();
    error GaranteInvalido();
    error GaranteNoInvitado();
    error MaxInvitados();
    error AvalDuplicado();
    error SinCertificar();
    error PlazoVencido();
    error PlazoNoVencido();
    error PeriodoInvalido();
    error ParteInvolucrada();
    error RecompensaSinFondos(uint256 requerido, uint256 disponible);
    error SinSaldo();
    error TransferenciaFallida();
    error WalletYaRegistrada();
    error IdentidadYaRegistrada();
    error DireccionInvalida();

    bytes32 public constant VERIFICADOR_ROLE = keccak256("VERIFICADOR_ROLE");
    bytes32 public constant ARBITRO_ROLE = keccak256("ARBITRO_ROLE");
    uint8 public constant MAX_GARANTES = 5;
    uint8 public constant AVALES_REQUERIDOS = 3;
    /// Plazo del arbitro para resolver una controversia; vencido, cualquiera liquida devolviendo todo.
    uint64 public constant PLAZO_CONTROVERSIA = 7 days;

    // Parametros inmutables
    uint256 public immutable montoGarantia;
    uint256 public immutable montoAval;
    uint256 public immutable fianzaDenuncia;
    uint256 public immutable recompensaPorGarante;
    uint64 public immutable plazoAvales;
    uint64 public immutable ventanaImpugnacion;
    uint64 public immutable plazoEvaluacionMin;
    uint64 public immutable plazoEvaluacionMax;
    address public immutable fondoCompensacion;

    // Almacenamiento
    mapping(uint256 => HojaVida) private hojas;
    mapping(uint256 => address[]) private garantes;
    mapping(uint256 => mapping(address => Aval)) private avales;
    mapping(uint256 => RegistroHistorial[]) private historial;
    mapping(address => uint256) public saldos;
    mapping(address => bytes32) public identidadDe;
    mapping(bytes32 => address) public walletDe;
    uint256 public poolRecompensas;
    uint256 public poolReservado;
    uint256 public totalHojasVida;

    constructor(
        address arbitro_,
        address fondoCompensacion_,
        address verificador_,
        uint256 montoGarantia_,
        uint64 plazoAvales_,
        uint64 ventanaImpugnacion_,
        uint64 plazoEvaluacionMin_,
        uint64 plazoEvaluacionMax_
    ) {
        if (
            arbitro_ == address(0) || fondoCompensacion_ == address(0) || verificador_ == address(0)
                || arbitro_ == fondoCompensacion_
        ) revert DireccionInvalida();
        if (montoGarantia_ == 0 || montoGarantia_ % 3 != 0) revert MontoIncorrecto(0, montoGarantia_);
        montoGarantia = montoGarantia_;
        uint256 tercio = montoGarantia_ / 3;
        montoAval = tercio;
        fianzaDenuncia = tercio;
        recompensaPorGarante = tercio;
        plazoAvales = plazoAvales_;
        ventanaImpugnacion = ventanaImpugnacion_;
        plazoEvaluacionMin = plazoEvaluacionMin_;
        plazoEvaluacionMax = plazoEvaluacionMax_;
        fondoCompensacion = fondoCompensacion_;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(VERIFICADOR_ROLE, verificador_);
        _grantRole(ARBITRO_ROLE, arbitro_);
    }

    modifier soloVerificado() {
        if (identidadDe[msg.sender] == bytes32(0)) revert NoVerificado();
        _;
    }

    // ---------------------------------------------------------------- Identidad

    function registrarIdentidad(address wallet, bytes32 identidadHash) external onlyRole(VERIFICADOR_ROLE) {
        if (wallet == address(0) || identidadHash == bytes32(0)) revert DireccionInvalida();
        if (identidadDe[wallet] != bytes32(0)) revert WalletYaRegistrada();
        if (walletDe[identidadHash] != address(0)) revert IdentidadYaRegistrada();
        identidadDe[wallet] = identidadHash;
        walletDe[identidadHash] = wallet;
        emit IdentidadRegistrada(wallet, identidadHash);
    }

    // ---------------------------------------------------------------- Ciclo de la hoja de vida

    function registrarHojaVida(bytes32 hashDocumento) external soloVerificado returns (uint256 id) {
        if (hashDocumento == bytes32(0)) revert HashInvalido();
        id = ++totalHojasVida;
        HojaVida storage h = hojas[id];
        h.id = id;
        h.postulante = msg.sender;
        h.hashDocumento = hashDocumento;
        h.version = 1;
        h.estado = EstadoHojaVida.Registrada;
        historial[id].push(RegistroHistorial(EstadoHojaVida.Registrada, msg.sender, uint64(block.timestamp)));
        emit HojaVidaRegistrada(id, msg.sender, hashDocumento);
    }

    function depositarGarantia(uint256 id) external payable soloVerificado {
        HojaVida storage h = _hv(id);
        _soloPostulante(h);
        _exigirEstado(h, EstadoHojaVida.Registrada);
        if (msg.value != montoGarantia) revert MontoIncorrecto(montoGarantia, msg.value);
        h.deposito = msg.value;
        h.vencimientoAvales = uint64(block.timestamp) + plazoAvales;
        _cambiarEstado(h, EstadoHojaVida.GarantiaDepositada);
        emit GarantiaDepositada(id, msg.sender, msg.value);
    }

    function invitarGarante(uint256 id, address garante) external soloVerificado {
        HojaVida storage h = _hv(id);
        _soloPostulante(h);
        if (h.estado != EstadoHojaVida.GarantiaDepositada && h.estado != EstadoHojaVida.PendienteAvales) {
            revert EstadoInvalido(uint8(h.estado));
        }
        if (garante == h.postulante || garante == fondoCompensacion) revert GaranteInvalido();
        if (identidadDe[garante] == bytes32(0)) revert NoVerificado();
        if (avales[id][garante].garante != address(0)) revert AvalDuplicado();
        if (h.totalInvitados >= MAX_GARANTES) revert MaxInvitados();
        avales[id][garante].garante = garante;
        garantes[id].push(garante);
        h.totalInvitados++;
        if (h.estado != EstadoHojaVida.PendienteAvales) _cambiarEstado(h, EstadoHojaVida.PendienteAvales);
        emit GaranteInvitado(id, garante);
    }

    function certificarCompetencias(uint256 id, bytes32 hashDocumento, bytes32 hashCompetencias)
        external
        soloVerificado
    {
        HojaVida storage h = _hv(id);
        _exigirEstado(h, EstadoHojaVida.PendienteAvales);
        Aval storage a = avales[id][msg.sender];
        if (a.garante == address(0)) revert GaranteNoInvitado();
        if (hashDocumento != h.hashDocumento) revert HashNoCoincide();
        if (hashCompetencias == bytes32(0)) revert HashInvalido();
        if (a.certificado && a.version == h.version) revert AvalDuplicado();
        if (block.timestamp > h.vencimientoAvales) revert PlazoVencido();
        a.certificado = true;
        a.version = h.version;
        a.hashCompetencias = hashCompetencias;
        emit CompetenciasCertificadas(id, msg.sender, hashDocumento, hashCompetencias);
    }

    function depositarAval(uint256 id) external payable soloVerificado {
        HojaVida storage h = _hv(id);
        _exigirEstado(h, EstadoHojaVida.PendienteAvales);
        Aval storage a = avales[id][msg.sender];
        if (a.garante == address(0)) revert GaranteNoInvitado();
        if (!a.certificado || a.version != h.version) revert SinCertificar();
        if (a.depositado) revert AvalDuplicado();
        if (msg.value != montoAval) revert MontoIncorrecto(montoAval, msg.value);
        if (block.timestamp > h.vencimientoAvales) revert PlazoVencido();
        a.depositado = true;
        a.monto = msg.value;
        h.avalesValidos++;
        emit AvalRegistrado(id, msg.sender, msg.value, h.avalesValidos);
        if (h.avalesValidos == AVALES_REQUERIDOS) _cambiarEstado(h, EstadoHojaVida.Certificada);
    }

    function validarCertificacion(uint256 id) external view returns (bool) {
        if (id == 0 || id > totalHojasVida) return false;
        HojaVida storage h = hojas[id];
        return h.avalesValidos >= AVALES_REQUERIDOS && h.estado == EstadoHojaVida.Certificada;
    }

    function actualizarHojaVida(uint256 id, bytes32 nuevoHash) external soloVerificado {
        HojaVida storage h = _hv(id);
        _soloPostulante(h);
        EstadoHojaVida e = h.estado;
        if (
            e != EstadoHojaVida.Registrada && e != EstadoHojaVida.GarantiaDepositada
                && e != EstadoHojaVida.PendienteAvales && e != EstadoHojaVida.Certificada
        ) revert EstadoInvalido(uint8(e));
        if (nuevoHash == bytes32(0) || nuevoHash == h.hashDocumento) revert HashInvalido();
        bytes32 anterior = h.hashDocumento;
        h.version++;
        h.hashDocumento = nuevoHash;
        address[] storage gs = garantes[id];
        for (uint256 i = 0; i < gs.length; i++) {
            Aval storage a = avales[id][gs[i]];
            if (a.depositado) _acreditar(id, a.garante, a.monto);
            a.certificado = false;
            a.depositado = false;
            a.monto = 0;
        }
        h.avalesValidos = 0;
        if (e == EstadoHojaVida.Certificada) {
            h.vencimientoAvales = uint64(block.timestamp) + plazoAvales;
            _cambiarEstado(h, EstadoHojaVida.PendienteAvales);
        }
        emit HojaVidaActualizada(id, anterior, nuevoHash, h.version);
    }

    function cancelarHojaVida(uint256 id) external soloVerificado {
        HojaVida storage h = _hv(id);
        _soloPostulante(h);
        EstadoHojaVida e = h.estado;
        if (
            e != EstadoHojaVida.Registrada && e != EstadoHojaVida.GarantiaDepositada
                && e != EstadoHojaVida.PendienteAvales
        ) revert EstadoInvalido(uint8(e));
        _devolverCustodia(h);
        _cambiarEstado(h, EstadoHojaVida.Cancelada);
    }

    // ---------------------------------------------------------------- Contratacion y evaluacion

    function financiarPoolRecompensas() external payable {
        if (msg.value == 0) revert MontoIncorrecto(1, 0);
        poolRecompensas += msg.value;
        emit PoolFinanciado(msg.sender, msg.value);
    }

    function contratarProfesional(uint256 id, uint64 periodoEvaluacion) external payable soloVerificado {
        HojaVida storage h = _hv(id);
        _exigirEstado(h, EstadoHojaVida.Certificada);
        if (msg.sender == h.postulante || msg.sender == fondoCompensacion || avales[id][msg.sender].garante != address(0))
        {
            revert ParteInvolucrada();
        }
        if (periodoEvaluacion < plazoEvaluacionMin || periodoEvaluacion > plazoEvaluacionMax) revert PeriodoInvalido();
        if (msg.value > 0) {
            poolRecompensas += msg.value;
            emit PoolFinanciado(msg.sender, msg.value);
        }
        uint256 reserva = recompensaPorGarante * AVALES_REQUERIDOS;
        if (poolRecompensas < reserva) revert RecompensaSinFondos(reserva, poolRecompensas);
        poolRecompensas -= reserva;
        poolReservado += reserva;
        h.recompensaReservada = reserva;
        h.contratante = msg.sender;
        h.finEvaluacion = uint64(block.timestamp) + periodoEvaluacion;
        _cambiarEstado(h, EstadoHojaVida.Contratada);
        emit ProfesionalContratado(id, msg.sender, h.finEvaluacion);
    }

    function evaluarProfesional(uint256 id, Resultado resultado) external payable soloVerificado {
        HojaVida storage h = _hv(id);
        if (msg.sender != h.contratante) revert NoAutorizado();
        _exigirEstado(h, EstadoHojaVida.Contratada);
        if (block.timestamp > h.finEvaluacion) revert PlazoVencido();
        // Ninguno no es una evaluacion valida
        if (resultado == Resultado.Ninguno) revert EstadoInvalido(uint8(h.estado));
        h.resultado = resultado;
        if (resultado == Resultado.Fraude) {
            if (msg.value != fianzaDenuncia) revert MontoIncorrecto(fianzaDenuncia, msg.value);
            h.fianzaDenuncia = msg.value;
            h.finImpugnacion = uint64(block.timestamp) + ventanaImpugnacion;
            _cambiarEstado(h, EstadoHojaVida.EnEvaluacion);
        } else {
            if (msg.value != 0) revert MontoIncorrecto(0, msg.value);
            _cambiarEstado(
                h, resultado == Resultado.Satisfactoria ? EstadoHojaVida.Aprobada : EstadoHojaVida.NoApta
            );
        }
        emit EvaluacionRegistrada(id, msg.sender, resultado, h.finImpugnacion);
    }

    function impugnarEvaluacion(uint256 id, bytes32 hashEvidencia) external soloVerificado {
        HojaVida storage h = _hv(id);
        Aval storage a = avales[id][msg.sender];
        bool avalValido = a.depositado && a.monto > 0 && a.version == h.version;
        if (msg.sender != h.postulante && !avalValido) revert NoAutorizado();
        _exigirEstado(h, EstadoHojaVida.EnEvaluacion);
        if (block.timestamp > h.finImpugnacion) revert PlazoVencido();
        if (hashEvidencia == bytes32(0)) revert HashInvalido();
        // En controversia, finImpugnacion pasa a ser el limite para que el arbitro resuelva
        h.finImpugnacion = uint64(block.timestamp) + PLAZO_CONTROVERSIA;
        _cambiarEstado(h, EstadoHojaVida.EnControversia);
        emit EvaluacionImpugnada(id, msg.sender, hashEvidencia);
    }

    function resolverControversia(uint256 id, bool fraudeConfirmado) external onlyRole(ARBITRO_ROLE) {
        HojaVida storage h = _hv(id);
        _exigirEstado(h, EstadoHojaVida.EnControversia);
        if (block.timestamp > h.finImpugnacion) revert PlazoVencido();
        if (
            msg.sender == h.postulante || msg.sender == h.contratante || avales[id][msg.sender].garante != address(0)
        ) revert ParteInvolucrada();
        if (fraudeConfirmado) {
            _cambiarEstado(h, EstadoHojaVida.Fraudulenta);
        } else {
            h.denunciaFalsa = true;
            _cambiarEstado(h, EstadoHojaVida.Aprobada);
        }
        emit ControversiaResuelta(id, msg.sender, fraudeConfirmado);
    }

    // ---------------------------------------------------------------- Liquidacion

    function liberarGarantias(uint256 id) external {
        HojaVida storage h = _hv(id);
        EstadoHojaVida e = h.estado;
        if (e == EstadoHojaVida.Aprobada) {
            _liquidarAprobada(h);
            _cambiarEstado(h, EstadoHojaVida.Liquidada);
        } else if (e == EstadoHojaVida.NoApta) {
            _devolverCustodia(h);
            _liberarReserva(h);
            _cambiarEstado(h, EstadoHojaVida.Liquidada);
        } else if (e == EstadoHojaVida.GarantiaDepositada || e == EstadoHojaVida.PendienteAvales) {
            if (block.timestamp <= h.vencimientoAvales) revert PlazoNoVencido();
            _devolverCustodia(h);
            _cambiarEstado(h, EstadoHojaVida.Cancelada);
        } else if (e == EstadoHojaVida.EnControversia) {
            // Arbitro inactivo: se devuelve todo como "no apto sin fraude", fianza al contratante
            if (block.timestamp <= h.finImpugnacion) revert PlazoNoVencido();
            _devolverCustodia(h);
            if (h.fianzaDenuncia > 0) {
                uint256 fianza = h.fianzaDenuncia;
                h.fianzaDenuncia = 0;
                _acreditar(id, h.contratante, fianza);
            }
            _liberarReserva(h);
            _cambiarEstado(h, EstadoHojaVida.Liquidada);
        } else if (e == EstadoHojaVida.Contratada) {
            if (block.timestamp <= h.finEvaluacion) revert PlazoNoVencido();
            _devolverCustodia(h);
            _liberarReserva(h);
            _cambiarEstado(h, EstadoHojaVida.Liquidada);
        } else {
            revert EstadoInvalido(uint8(e));
        }
    }

    function ejecutarPenalizacion(uint256 id) external {
        HojaVida storage h = _hv(id);
        EstadoHojaVida e = h.estado;
        if (e == EstadoHojaVida.EnEvaluacion) {
            if (block.timestamp <= h.finImpugnacion) revert PlazoNoVencido();
            _cambiarEstado(h, EstadoHojaVida.Fraudulenta);
        } else if (e != EstadoHojaVida.Fraudulenta) {
            revert EstadoInvalido(uint8(e));
        }
        uint256 total;
        if (h.deposito > 0) {
            emit PenalizacionEjecutada(id, h.postulante, h.deposito);
            total += h.deposito;
            h.deposito = 0;
        }
        address[] storage gs = garantes[id];
        for (uint256 i = 0; i < gs.length; i++) {
            Aval storage a = avales[id][gs[i]];
            if (a.monto > 0) {
                emit PenalizacionEjecutada(id, a.garante, a.monto);
                total += a.monto;
                a.monto = 0;
            }
        }
        saldos[fondoCompensacion] += total;
        if (h.fianzaDenuncia > 0) {
            uint256 fianza = h.fianzaDenuncia;
            h.fianzaDenuncia = 0;
            _acreditar(id, h.contratante, fianza);
        }
        _liberarReserva(h);
        _cambiarEstado(h, EstadoHojaVida.Liquidada);
    }

    function retirarFondos() external nonReentrant {
        uint256 monto = saldos[msg.sender];
        if (monto == 0) revert SinSaldo();
        saldos[msg.sender] = 0;
        (bool ok,) = payable(msg.sender).call{value: monto}("");
        if (!ok) revert TransferenciaFallida();
        emit FondosRetirados(msg.sender, monto);
    }

    // ---------------------------------------------------------------- Lectura

    function consultarHistorial(uint256 id) external view returns (RegistroHistorial[] memory) {
        _hv(id);
        return historial[id];
    }

    function obtenerHojaVida(uint256 id) external view returns (HojaVida memory) {
        return _hv(id);
    }

    function obtenerAvales(uint256 id) external view returns (Aval[] memory res) {
        _hv(id);
        address[] storage gs = garantes[id];
        res = new Aval[](gs.length);
        for (uint256 i = 0; i < gs.length; i++) {
            res[i] = avales[id][gs[i]];
        }
    }

    // ---------------------------------------------------------------- Internas

    function _hv(uint256 id) internal view returns (HojaVida storage) {
        if (id == 0 || id > totalHojasVida) revert HojaVidaInexistente();
        return hojas[id];
    }

    function _soloPostulante(HojaVida storage h) internal view {
        if (msg.sender != h.postulante) revert NoAutorizado();
    }

    function _exigirEstado(HojaVida storage h, EstadoHojaVida esperado) internal view {
        if (h.estado != esperado) revert EstadoInvalido(uint8(h.estado));
    }

    function _cambiarEstado(HojaVida storage h, EstadoHojaVida nuevo) internal {
        EstadoHojaVida anterior = h.estado;
        h.estado = nuevo;
        historial[h.id].push(RegistroHistorial(nuevo, msg.sender, uint64(block.timestamp)));
        emit EstadoCambiado(h.id, anterior, nuevo);
    }

    function _acreditar(uint256 id, address a, uint256 monto) internal {
        saldos[a] += monto;
        emit GarantiaLiberada(id, a, monto);
    }

    /// Devuelve deposito del postulante y avales en custodia (sin recompensa).
    function _devolverCustodia(HojaVida storage h) internal {
        uint256 id = h.id;
        if (h.deposito > 0) {
            uint256 d = h.deposito;
            h.deposito = 0;
            _acreditar(id, h.postulante, d);
        }
        address[] storage gs = garantes[id];
        for (uint256 i = 0; i < gs.length; i++) {
            Aval storage a = avales[id][gs[i]];
            if (a.monto > 0) {
                uint256 m = a.monto;
                a.monto = 0;
                _acreditar(id, a.garante, m);
            }
        }
    }

    /// Devuelve la reserva de recompensa al pool.
    function _liberarReserva(HojaVida storage h) internal {
        uint256 r = h.recompensaReservada;
        if (r > 0) {
            h.recompensaReservada = 0;
            poolReservado -= r;
            poolRecompensas += r;
        }
    }

    /// Aprobada: garantias de vuelta, recompensa a garantes validos, fianza al postulante si denuncia falsa.
    function _liquidarAprobada(HojaVida storage h) internal {
        uint256 id = h.id;
        uint256 pagado;
        if (h.deposito > 0) {
            uint256 d = h.deposito;
            h.deposito = 0;
            _acreditar(id, h.postulante, d);
        }
        if (h.fianzaDenuncia > 0) {
            uint256 f = h.fianzaDenuncia;
            h.fianzaDenuncia = 0;
            _acreditar(id, h.postulante, f);
        }
        address[] storage gs = garantes[id];
        for (uint256 i = 0; i < gs.length; i++) {
            Aval storage a = avales[id][gs[i]];
            if (a.monto > 0) {
                uint256 m = a.monto + recompensaPorGarante;
                a.monto = 0;
                pagado += recompensaPorGarante;
                _acreditar(id, a.garante, m);
            }
        }
        uint256 reserva = h.recompensaReservada;
        h.recompensaReservada = 0;
        poolReservado -= reserva;
        poolRecompensas += reserva - pagado;
    }
}
