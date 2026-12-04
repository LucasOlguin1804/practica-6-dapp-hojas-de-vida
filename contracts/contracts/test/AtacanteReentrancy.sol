// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IHojasDeVida {
    function registrarHojaVida(bytes32 hashDocumento) external returns (uint256);
    function depositarGarantia(uint256 id) external payable;
    function cancelarHojaVida(uint256 id) external;
    function retirarFondos() external;
}

/// Solo para pruebas: intenta reentrar a retirarFondos() desde receive().
contract AtacanteReentrancy {
    IHojasDeVida public immutable objetivo;
    bool public silenciar; // true: captura el fallo de la reentrada y deja pasar el pago
    uint256 public intentos;
    bool public reentradaFallo;

    constructor(address objetivo_) {
        objetivo = IHojasDeVida(objetivo_);
    }

    function setSilenciar(bool v) external {
        silenciar = v;
    }

    function registrar(bytes32 h) external returns (uint256) {
        return objetivo.registrarHojaVida(h);
    }

    function depositar(uint256 id) external payable {
        objetivo.depositarGarantia{value: msg.value}(id);
    }

    function cancelar(uint256 id) external {
        objetivo.cancelarHojaVida(id);
    }

    function retirar() external {
        objetivo.retirarFondos();
    }

    receive() external payable {
        intentos++;
        if (silenciar) {
            try objetivo.retirarFondos() {} catch {
                reentradaFallo = true;
            }
        } else {
            objetivo.retirarFondos();
        }
    }
}
